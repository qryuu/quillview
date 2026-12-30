import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppStateManager } from '../../src/main/appState';
import { McpHttpServer } from '../../src/main/mcpServer';
import { SettingsManager } from '../../src/main/settings';
import type { McpStateSyncEvent } from '../../src/shared/ipc';

const SAMPLES_DIR = path.resolve(process.cwd(), 'samples');
const STDIO_SCRIPT = path.resolve(process.cwd(), 'dist', 'electron', 'mcp-stdio.js');

async function rpcPost(
  endpointUrl: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: any }> {
  const res = await fetch(endpointUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    data: text ? JSON.parse(text) : null,
  };
}

function runStdioBridge(args: string[], inputLines: string[]): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [STDIO_SCRIPT, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf-8');
    child.stderr.setEncoding('utf-8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`mcp-stdio exited with code ${code}: ${stderr}`));
        return;
      }
      const parsed = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => JSON.parse(l));
      resolve(parsed);
    });

    child.stdin.write(inputLines.join('\n') + '\n');
    child.stdin.end();
  });
}

describe('mcpServer + mcp-stdio integration', () => {
  let workspaceDir: string;
  let userDataDir: string;
  let appState: AppStateManager;
  let mcpServer: McpHttpServer;
  let syncEvents: McpStateSyncEvent[];
  let endpointUrl: string;
  let port: number;

  beforeEach(async () => {
    workspaceDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-mcp-ws-'));
    userDataDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-mcp-ud-'));
    await fs.promises.cp(SAMPLES_DIR, path.join(workspaceDir, 'samples'), { recursive: true });

    syncEvents = [];
    const settingsManager = new SettingsManager({ userDataDir });
    appState = new AppStateManager({
      settingsManager,
      enableWatcher: false,
      onStateSyncedFromMcp: (evt) => syncEvents.push(evt),
    });
    await appState.setWorkspace(workspaceDir);

    mcpServer = new McpHttpServer({
      appState,
      preferredPort: 0,
      userDataDir,
    });
    const started = await mcpServer.start();
    endpointUrl = started.endpointUrl;
    port = started.port;
  });

  afterEach(async () => {
    await mcpServer.stop();
    appState.dispose();
    await fs.promises.rm(workspaceDir, { recursive: true, force: true });
    await fs.promises.rm(userDataDir, { recursive: true, force: true });
  });

  it('serves /health, writes discovery file, and implements MCP protocol lifecycle', async () => {
    const healthUrl = `http://127.0.0.1:${port}/health`;
    const healthRes = await fetch(healthUrl);
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.ok).toBe(true);
    expect(healthJson.server).toBe('quillview-mcp');
    expect(healthJson.port).toBe(port);

    const discoveryPath = path.join(userDataDir, 'mcp-endpoint.json');
    expect(fs.existsSync(discoveryPath)).toBe(true);
    const discovery = JSON.parse(fs.readFileSync(discoveryPath, 'utf-8'));
    expect(discovery.endpointUrl).toBe(endpointUrl);

    const initOld = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', clientInfo: { name: 'test', version: '1.0' } },
    });
    expect(initOld.data.result.protocolVersion).toBe('2024-11-05');

    const initNew = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1.0' } },
    });
    expect(initNew.data.result.protocolVersion).toBe('2025-03-26');

    const notifyRes = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notifyRes.status).toBe(202);

    const listRes = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    });
    const toolNames = listRes.data.result.tools.map((t: any) => t.name);
    expect(toolNames).toEqual([
      'get_open_files',
      'get_active_context',
      'get_comments',
      'add_comment',
      'open_file_tab',
      'propose_file_edit',
      'open_preview_tab',
    ]);
    for (const tool of listRes.data.result.tools) {
      expect(tool.annotations).toBeDefined();
      expect(typeof tool.annotations.readOnlyHint).toBe('boolean');
      expect(tool.annotations.destructiveHint).toBe(false);
    }
  });

  it('supports tool calls, preserves dirty buffers, derives CSV columnName, and serves resources', async () => {
    // 1. open_file_tab via MCP
    const openCode = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'open_file_tab',
        arguments: { filePath: 'samples/sample_code.ts', startLine: 10, endLine: 15 },
      },
    });
    const openPayload = JSON.parse(openCode.data.result.content[0].text);
    expect(openPayload.relativePath).toBe('samples/sample_code.ts');
    expect(openPayload.selection).toEqual({ type: 'lines', startLine: 10, endLine: 15 });
    expect(syncEvents.some((e) => e.eventType === 'tab-opened')).toBe(true);

    // 2. Dirty buffer preservation when MCP refocuses an already-open dirty tab
    const activeTab = appState.getActiveTab()!;
    appState.updateTabContent(activeTab.id, '// unsaved local edit\n' + activeTab.content);
    expect(activeTab.dirty).toBe(true);

    await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'open_file_tab',
        arguments: { filePath: 'samples/sample_code.ts', startLine: 20, endLine: 22 },
      },
    });
    expect(appState.getActiveTab()!.dirty).toBe(true);
    expect(appState.getActiveTab()!.content.startsWith('// unsaved local edit')).toBe(true);
    expect(appState.getActiveTab()!.selection).toEqual({
      type: 'lines',
      startLine: 20,
      endLine: 22,
    });

    // 3. add_comment on Shift_JIS CSV derives columnName from header
    const addCsvComment = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: {
        name: 'add_comment',
        arguments: {
          filePath: 'samples/sales_sjis.csv',
          csvRow: 0,
          csvCol: 4,
          severity: 'fix',
          body: 'Verify Tokyo HQ sales total',
        },
      },
    });
    expect(addCsvComment.data.result.isError).toBeUndefined();
    const createdAnn = JSON.parse(addCsvComment.data.result.content[0].text);
    expect(createdAnn.target).toEqual({
      kind: 'csv-cell',
      row: 0,
      col: 4,
      columnName: '売上高',
    });

    // 4. Reject path traversal in add_comment
    const traversal = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: {
        name: 'add_comment',
        arguments: { filePath: '../outside.txt', body: 'Should fail' },
      },
    });
    expect(traversal.data.result.isError).toBe(true);

    // 5. get_open_files, get_active_context, get_comments
    const openFilesRes = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: { name: 'get_open_files', arguments: {} },
    });
    expect(JSON.parse(openFilesRes.data.result.content[0].text).openFiles).toHaveLength(1);

    const activeCtxRes = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/call',
      params: { name: 'get_active_context', arguments: { includeContent: true } },
    });
    const ctx = JSON.parse(activeCtxRes.data.result.content[0].text);
    expect(ctx.content).toContain('// unsaved local edit');

    const commentsRes = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/call',
      params: { name: 'get_comments', arguments: { filePath: 'samples/sales_sjis.csv' } },
    });
    expect(JSON.parse(commentsRes.data.result.content[0].text).comments).toHaveLength(1);

    // 6. resources/list & resources/read
    const resList = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 17,
      method: 'resources/list',
    });
    const firstUri = resList.data.result.resources[0].uri;
    expect(firstUri).toBe('quillview://tab/samples%2Fsample_code.ts');

    const resRead = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 18,
      method: 'resources/read',
      params: { uri: firstUri },
    });
    expect(resRead.data.result.contents[0].text).toContain('// unsaved local edit');
  });

  it('forwards JSON-RPC via built dist/electron/mcp-stdio.js and reports -32000 when unreachable', async () => {
    expect(fs.existsSync(STDIO_SCRIPT)).toBe(true);

    const responses = await runStdioBridge(
      ['--user-data-dir', userDataDir],
      [
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2024-11-05' },
        }),
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
        JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'get_open_files', arguments: {} },
        }),
      ],
    );

    expect(responses).toHaveLength(3);
    expect(responses[0].result.serverInfo.name).toBe('quillview-mcp');
    expect(responses[1].result.tools).toHaveLength(7);
    expect(JSON.parse(responses[2].result.content[0].text).openFiles).toEqual([]);

    const missingDir = path.join(userDataDir, 'nonexistent-ud');
    const errResponses = await runStdioBridge(
      ['--user-data-dir', missingDir],
      [JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'initialize' })],
    );
    expect(errResponses).toHaveLength(1);
    expect(errResponses[0].id).toBe(99);
    expect(errResponses[0].error.code).toBe(-32000);
  });

  it('rejects non-number integer args, non-object arguments, and malformed resource URIs', async () => {
    const badCommentArgs: Array<Record<string, unknown>> = [
      { filePath: 'samples/sales_sjis.csv', body: 'bad', csvRow: true },
      { filePath: 'samples/sales_sjis.csv', body: 'bad', csvRow: null },
      { filePath: 'samples/sales_sjis.csv', body: 'bad', csvRow: '1' },
      { filePath: 'samples/showcase.md', body: 'bad', paragraphIndex: false },
      { filePath: 'samples/sample_code.ts', body: 'bad', startLine: '1' },
    ];

    for (let i = 0; i < badCommentArgs.length; i++) {
      const res = await rpcPost(endpointUrl, {
        jsonrpc: '2.0',
        id: 100 + i,
        method: 'tools/call',
        params: { name: 'add_comment', arguments: badCommentArgs[i] },
      });
      expect(res.data.result?.isError).toBe(true);
    }

    const badOpenTabArgs: Array<Record<string, unknown>> = [
      { filePath: 'samples/sample_code.ts', startLine: true },
      { filePath: 'samples/sales_sjis.csv', csvRow: null },
    ];

    for (let i = 0; i < badOpenTabArgs.length; i++) {
      const res = await rpcPost(endpointUrl, {
        jsonrpc: '2.0',
        id: 200 + i,
        method: 'tools/call',
        params: { name: 'open_file_tab', arguments: badOpenTabArgs[i] },
      });
      expect(res.data.result?.isError).toBe(true);
    }

    const nonObjectArgs = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 300,
      method: 'tools/call',
      params: { name: 'get_open_files', arguments: ['bad'] },
    });
    expect(nonObjectArgs.data.error?.code).toBe(-32602);

    const malformedUri = await rpcPost(endpointUrl, {
      jsonrpc: '2.0',
      id: 301,
      method: 'resources/read',
      params: { uri: 'quillview://tab/%E0%A4%A' },
    });
    expect(malformedUri.data.error?.code).toBe(-32602);
  });

  it('enforces Bearer auth, serves CORS preflight, and applies propose_file_edit safely to buffer only', async () => {
    const secretToken = 'qv_test_cloud_muse_token_12345';
    await appState.saveSettings({ mcpAuthToken: secretToken });
    await mcpServer.syncDiscoveryFile();

    // 1. OPTIONS CORS preflight succeeds without auth
    const preflight = await fetch(endpointUrl, { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization');

    // 2. /health reports authRequired: true
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    const healthJson = await healthRes.json();
    expect(healthJson.authRequired).toBe(true);

    // 3. Unauthenticated or wrong token POST /mcp is rejected with 401
    const unauth = await rpcPost(endpointUrl, { jsonrpc: '2.0', id: 400, method: 'ping' });
    expect(unauth.status).toBe(401);

    const wrongAuth = await rpcPost(
      endpointUrl,
      { jsonrpc: '2.0', id: 401, method: 'ping' },
      { Authorization: 'Bearer wrong_token' },
    );
    expect(wrongAuth.status).toBe(401);

    // 4. Valid Bearer token succeeds and propose_file_edit updates buffer without touching disk
    const originalDisk = await fs.promises.readFile(
      path.join(workspaceDir, 'samples', 'showcase.md'),
      'utf-8',
    );
    const proposedText = `${originalDisk}\n## Cloud Meta Muse Proposed Section\n`;

    const proposeRes = await rpcPost(
      endpointUrl,
      {
        jsonrpc: '2.0',
        id: 402,
        method: 'tools/call',
        params: {
          name: 'propose_file_edit',
          arguments: {
            filePath: 'samples/showcase.md',
            content: proposedText,
            summary: 'Formatted Markdown via Cloud Meta Muse',
          },
        },
      },
      { Authorization: `Bearer ${secretToken}` },
    );
    expect(proposeRes.status).toBe(200);
    expect(proposeRes.data.result.isError).toBeUndefined();
    const proposePayload = JSON.parse(proposeRes.data.result.content[0].text);
    expect(proposePayload.dirty).toBe(true);
    expect(proposePayload.savedToDisk).toBe(false);
    expect(proposePayload.diffStats.added).toBeGreaterThan(0);

    // Disk must remain untouched until user explicitly saves
    const diskAfter = await fs.promises.readFile(
      path.join(workspaceDir, 'samples', 'showcase.md'),
      'utf-8',
    );
    expect(diskAfter).toBe(originalDisk);
    expect(appState.getActiveTab()?.content).toBe(proposedText);
    expect(syncEvents.some((e) => e.eventType === 'edit-proposed')).toBe(true);

    // 5. Local stdio bridge seamlessly picks up authToken from discovery file
    const stdioRes = await runStdioBridge(
      ['--user-data-dir', userDataDir],
      [JSON.stringify({ jsonrpc: '2.0', id: 403, method: 'ping' })],
    );
    expect(stdioRes).toHaveLength(1);
    expect(stdioRes[0].result).toEqual({});
  });

  it('allows external files inside mcpAllowedRoots and opens/updates in-memory preview tabs', async () => {
    const externalDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-ext-artifacts-'));
    const blockedDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quillview-blocked-'));
    try {
      const artifactFile = path.join(externalDir, 'artifact_report.md');
      const blockedFile = path.join(blockedDir, 'secret.md');
      await fs.promises.writeFile(artifactFile, '# Artifact Report\n\nGenerated externally.\n', 'utf-8');
      await fs.promises.writeFile(blockedFile, '# Blocked\n', 'utf-8');

      // Before allowing externalDir, opening artifactFile must fail
      const deniedRes = await rpcPost(endpointUrl, {
        jsonrpc: '2.0',
        id: 500,
        method: 'tools/call',
        params: { name: 'open_file_tab', arguments: { filePath: artifactFile } },
      });
      expect(deniedRes.data.result.isError).toBe(true);

      // Register externalDir in mcpAllowedRoots
      await appState.saveSettings({ mcpAllowedRoots: [externalDir] });

      const allowedRes = await rpcPost(endpointUrl, {
        jsonrpc: '2.0',
        id: 501,
        method: 'tools/call',
        params: { name: 'open_file_tab', arguments: { filePath: artifactFile } },
      });
      expect(allowedRes.data.result.isError).toBeUndefined();
      const allowedPayload = JSON.parse(allowedRes.data.result.content[0].text);
      expect(allowedPayload.isExternal).toBe(true);
      expect(allowedPayload.relativePath).toBe('[external]/artifact_report.md');

      // Unregistered directory remains blocked
      const stillBlockedRes = await rpcPost(endpointUrl, {
        jsonrpc: '2.0',
        id: 502,
        method: 'tools/call',
        params: { name: 'open_file_tab', arguments: { filePath: blockedFile } },
      });
      expect(stillBlockedRes.data.result.isError).toBe(true);

      // open_preview_tab creates an in-memory Markdown tab and updates it in place by tabId
      const preview1 = await rpcPost(endpointUrl, {
        jsonrpc: '2.0',
        id: 503,
        method: 'tools/call',
        params: {
          name: 'open_preview_tab',
          arguments: {
            tabId: 'muse-summary',
            title: 'Muse Summary.md',
            content: '# Draft 1\n\nInitial preview.',
          },
        },
      });
      expect(preview1.data.result.isError).toBeUndefined();
      const preview1Payload = JSON.parse(preview1.data.result.content[0].text);
      expect(preview1Payload.isVirtual).toBe(true);
      expect(preview1Payload.kind).toBe('markdown');
      expect(appState.getActiveTab()?.content).toContain('Draft 1');

      const preview2 = await rpcPost(endpointUrl, {
        jsonrpc: '2.0',
        id: 504,
        method: 'tools/call',
        params: {
          name: 'open_preview_tab',
          arguments: {
            tabId: 'muse-summary',
            title: 'Muse Summary.md',
            content: '# Draft 2\n\nUpdated preview.',
          },
        },
      });
      expect(preview2.data.result.isError).toBeUndefined();
      expect(appState.getActiveTab()?.content).toContain('Draft 2');
      // Same virtual tab updated in place rather than duplicated
      const virtualTabs = appState.getTabs().filter((t) => t.isVirtual);
      expect(virtualTabs).toHaveLength(1);
    } finally {
      await fs.promises.rm(externalDir, { recursive: true, force: true });
      await fs.promises.rm(blockedDir, { recursive: true, force: true });
    }
  });
});
