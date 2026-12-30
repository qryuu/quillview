import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseCsv } from '../core/csv';
import { computeLineDiff } from '../core/diff';
import type {
  AnnotationSeverity,
  AnnotationTarget,
  FileKind,
  LanguageId,
} from '../core/types';
import type { AppStateManager } from './appState';
import {
  detectFileKind,
  readWorkspaceFile,
  resolveSafeAllowedPath,
  toWorkspaceRelativePath,
} from './fileService';

const SUPPORTED_PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26'] as const;
const SERVER_INFO = { name: 'quillview-mcp', version: '0.1.0' };
const MAX_BODY_BYTES = 5 * 1024 * 1024;

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpEndpointDiscovery {
  pid: number;
  host: '127.0.0.1';
  port: number;
  endpointUrl: string;
  authRequired?: boolean;
  authToken?: string;
  workspaceRoot: string | null;
  startedAt: string;
}

export interface McpHttpServerOptions {
  appState: AppStateManager;
  preferredPort?: number;
  userDataDir?: string;
}

const VALID_SEVERITIES = new Set<AnnotationSeverity>(['fix', 'question', 'refactor', 'note']);

const MCP_TOOLS = [
  {
    name: 'get_open_files',
    description: 'List open tabs and active file status in QuillView.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      title: 'Get Open Files',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'get_active_context',
    description: 'Get the currently active tab, selection state, review comments, and optional content.',
    inputSchema: {
      type: 'object',
      properties: {
        includeContent: {
          type: 'boolean',
          description: 'Include full text content of the active tab.',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: 'Get Active Context',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'get_comments',
    description: 'Retrieve review annotations/comments filtered optionally by filePath and status.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Relative or absolute path within workspace.' },
        status: { type: 'string', enum: ['open', 'resolved'] },
      },
      additionalProperties: false,
    },
    annotations: {
      title: 'Get Review Comments',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'add_comment',
    description: 'Attach a review comment to a file line range, Markdown paragraph, or CSV cell.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        body: { type: 'string' },
        severity: { type: 'string', enum: ['fix', 'question', 'refactor', 'note'] },
        startLine: { type: 'integer', minimum: 1 },
        endLine: { type: 'integer', minimum: 1 },
        paragraphIndex: { type: 'integer', minimum: 0 },
        csvRow: { type: 'integer', minimum: 0 },
        csvCol: { type: 'integer', minimum: 0 },
      },
      required: ['filePath', 'body'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Add Review Comment',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'open_file_tab',
    description: 'Open or focus a file tab in QuillView and optionally select a line range or CSV cell.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        startLine: { type: 'integer', minimum: 1 },
        endLine: { type: 'integer', minimum: 1 },
        csvRow: { type: 'integer', minimum: 0 },
        csvCol: { type: 'integer', minimum: 0 },
      },
      required: ['filePath'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Open File Tab',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'propose_file_edit',
    description:
      'Update the unsaved editor buffer of an open or workspace file without writing to disk, so the user can review the diff and explicitly save in QuillView. Ideal for remote cloud agents such as Meta Muse.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Optional relative or absolute workspace file path. Defaults to the currently active tab.',
        },
        content: {
          type: 'string',
          description: 'Proposed full text content for the editor buffer.',
        },
        summary: {
          type: 'string',
          description: 'Optional short summary describing the proposed edit.',
        },
      },
      required: ['content'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Propose File Edit (Unsaved Buffer)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'open_preview_tab',
    description:
      'Open or update an in-memory preview tab in QuillView (Markdown, CSV, or Code) without requiring a local file on disk. Ideal for displaying AI-generated reports, artifacts, or Cloud Meta Muse outputs.',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Display title / virtual filename (e.g. "report.md", "summary.csv", "snippet.ts").',
        },
        content: {
          type: 'string',
          description: 'Text content to display in the preview tab.',
        },
        kind: {
          type: 'string',
          enum: ['markdown', 'csv', 'code'],
          description: 'Optional viewer mode override. Inferred from title extension when omitted.',
        },
        language: {
          type: 'string',
          description: 'Optional syntax highlighting language when kind is code.',
        },
        tabId: {
          type: 'string',
          description: 'Optional stable identifier to update an existing preview tab in place.',
        },
      },
      required: ['title', 'content'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Open Preview Tab (In-Memory)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

function getMimeTypeForKind(kind: FileKind, filePath: string): string {
  if (kind === 'markdown') {
    return 'text/markdown';
  }
  if (kind === 'csv') {
    return 'text/csv';
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') {
    return 'application/json';
  }
  return 'text/plain';
}

export class McpHttpServer {
  private readonly appState: AppStateManager;
  private readonly preferredPort: number;
  private readonly discoveryFilePath: string | null;

  private server: http.Server | null = null;
  private boundPort = 0;

  constructor(options: McpHttpServerOptions) {
    this.appState = options.appState;
    this.preferredPort = options.preferredPort ?? 39420;
    this.discoveryFilePath = options.userDataDir
      ? path.join(path.resolve(options.userDataDir), 'mcp-endpoint.json')
      : null;
  }

  public getPort(): number {
    return this.boundPort;
  }

  public getEndpointUrl(): string {
    return this.boundPort > 0 ? `http://127.0.0.1:${this.boundPort}/mcp` : '';
  }

  public async start(): Promise<{ port: number; endpointUrl: string }> {
    if (this.server) {
      return { port: this.boundPort, endpointUrl: this.getEndpointUrl() };
    }

    const listenOnPort = (port: number): Promise<number> =>
      new Promise((resolve, reject) => {
        const srv = http.createServer((req, res) => {
          void this.handleHttpRequest(req, res);
        });
        const onError = (err: NodeJS.ErrnoException) => {
          srv.removeListener('listening', onListening);
          try {
            srv.close();
          } catch {
            // ignore
          }
          reject(err);
        };
        const onListening = () => {
          srv.removeListener('error', onError);
          const addr = srv.address();
          if (!addr || typeof addr === 'string') {
            reject(new Error('Failed to obtain bound MCP server address'));
            return;
          }
          this.server = srv;
          resolve(addr.port);
        };
        srv.once('error', onError);
        srv.once('listening', onListening);
        srv.listen(port, '127.0.0.1');
      });

    try {
      this.boundPort = await listenOnPort(this.preferredPort);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (this.preferredPort !== 0 && code === 'EADDRINUSE') {
        this.boundPort = await listenOnPort(0);
      } else {
        throw err;
      }
    }

    this.appState.setMcpRunningState(true, this.boundPort);
    await this.writeDiscoveryFile();

    return {
      port: this.boundPort,
      endpointUrl: this.getEndpointUrl(),
    };
  }

  public async stop(): Promise<void> {
    this.appState.setMcpRunningState(false, 0);
    await this.removeDiscoveryFile();

    const srv = this.server;
    this.server = null;
    this.boundPort = 0;

    if (!srv) {
      return;
    }

    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  public async syncDiscoveryFile(): Promise<void> {
    await this.writeDiscoveryFile();
  }

  private async writeDiscoveryFile(): Promise<void> {
    if (!this.discoveryFilePath || this.boundPort <= 0) {
      return;
    }
    const authToken = this.appState.getSettings().mcpAuthToken.trim();
    const payload: McpEndpointDiscovery = {
      pid: process.pid,
      host: '127.0.0.1',
      port: this.boundPort,
      endpointUrl: this.getEndpointUrl(),
      authRequired: authToken.length > 0,
      ...(authToken ? { authToken } : {}),
      workspaceRoot: this.appState.getWorkspaceRoot(),
      startedAt: new Date().toISOString(),
    };
    await fs.promises.mkdir(path.dirname(this.discoveryFilePath), { recursive: true });
    await fs.promises.writeFile(this.discoveryFilePath, JSON.stringify(payload, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  }

  private async removeDiscoveryFile(): Promise<void> {
    if (!this.discoveryFilePath) {
      return;
    }
    try {
      if (!fs.existsSync(this.discoveryFilePath)) {
        return;
      }
      const raw = await fs.promises.readFile(this.discoveryFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<McpEndpointDiscovery>;
      if (parsed.pid === undefined || parsed.pid === process.pid) {
        await fs.promises.unlink(this.discoveryFilePath);
      }
    } catch {
      // ignore cleanup failures
    }
  }

  private isAuthorizedRequest(req: http.IncomingMessage): boolean {
    const expectedToken = this.appState.getSettings().mcpAuthToken.trim();
    if (!expectedToken) {
      return true;
    }

    const candidates: string[] = [];
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.trim()) {
      const trimmedAuth = authHeader.trim();
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(trimmedAuth);
      if (bearerMatch) {
        candidates.push(bearerMatch[1].trim());
      } else if (!trimmedAuth.includes(' ')) {
        // Support clients whose secret vault injects the raw token into Authorization
        candidates.push(trimmedAuth);
      }
    }

    const apiKeyHeader = req.headers['x-api-key'];
    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
      candidates.push(apiKeyHeader.trim());
    }

    const expected = Buffer.from(expectedToken, 'utf-8');
    for (const candidate of candidates) {
      const provided = Buffer.from(candidate, 'utf-8');
      if (provided.length === expected.length && crypto.timingSafeEqual(provided, expected)) {
        return true;
      }
    }
    return false;
  }

  private applyCorsHeaders(res: http.ServerResponse): void {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-API-Key, Mcp-Session-Id',
    );
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const reqPath = (req.url ?? '/').split('?')[0];
    this.applyCorsHeaders(res);

    if (req.method === 'OPTIONS' && reqPath === '/mcp') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && reqPath === '/health') {
      const authRequired = this.appState.getSettings().mcpAuthToken.trim().length > 0;
      this.sendJson(res, 200, {
        ok: true,
        server: SERVER_INFO.name,
        port: this.boundPort,
        authRequired,
        workspaceRoot: this.appState.getWorkspaceRoot(),
      });
      return;
    }

    if (req.method === 'POST' && reqPath === '/mcp') {
      if (!this.isAuthorizedRequest(req)) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="quillview-mcp"');
        this.sendJson(res, 401, {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message: 'Unauthorized: valid Bearer token required',
          },
        });
        return;
      }
      let rawBody: string;
      try {
        rawBody = await this.readBody(req);
      } catch (err) {
        this.sendJson(res, 413, {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32600,
            message: err instanceof Error ? err.message : 'Request body too large',
          },
        });
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        this.sendJson(res, 200, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON' },
        });
        return;
      }

      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          this.sendJson(res, 200, {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Invalid Request: empty batch' },
          });
          return;
        }
        const responses: JsonRpcResponse[] = [];
        for (const item of parsed) {
          const resp = await this.dispatchJsonRpc(item);
          if (resp) {
            responses.push(resp);
          }
        }
        if (responses.length === 0) {
          res.writeHead(202);
          res.end();
        } else {
          this.sendJson(res, 200, responses);
        }
        return;
      }

      const response = await this.dispatchJsonRpc(parsed);
      if (!response) {
        res.writeHead(202);
        res.end();
        return;
      }
      this.sendJson(res, 200, response);
      return;
    }

    this.sendJson(res, 404, { error: 'Not Found' });
  }

  private async dispatchJsonRpc(raw: unknown): Promise<JsonRpcResponse | null> {
    if (!raw || typeof raw !== 'object') {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      };
    }

    const req = raw as JsonRpcRequest;
    const hasId = req.id !== undefined && req.id !== null;
    const id = hasId ? (req.id as string | number) : null;

    if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request: expected jsonrpc 2.0 and method' },
      };
    }

    // Notifications (including notifications/initialized) do not receive a JSON-RPC result
    if (req.method === 'notifications/initialized' || req.method.startsWith('notifications/') || !hasId) {
      return null;
    }

    const params = req.params && typeof req.params === 'object' ? req.params : {};

    try {
      switch (req.method) {
        case 'initialize': {
          const requestedVersion =
            typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
          const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(
            requestedVersion,
          )
            ? requestedVersion
            : SUPPORTED_PROTOCOL_VERSIONS[0];

          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion,
              capabilities: {
                tools: { listChanged: false },
                resources: { listChanged: false },
              },
              serverInfo: SERVER_INFO,
            },
          };
        }

        case 'ping':
          return { jsonrpc: '2.0', id, result: {} };

        case 'tools/list':
          return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };

        case 'tools/call': {
          const toolName = params.name;
          if (typeof toolName !== 'string' || !toolName) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: 'Invalid params: tool name is required' },
            };
          }
          const rawArgs = params.arguments;
          if (
            rawArgs !== undefined &&
            (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs))
          ) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: 'Invalid params: arguments must be an object' },
            };
          }
          const args = (rawArgs as Record<string, unknown> | undefined) ?? {};

          const callResult = await this.executeTool(toolName, args);
          return { jsonrpc: '2.0', id, result: callResult };
        }

        case 'resources/list': {
          const resources = this.appState.getTabs().map((tab) => ({
            uri: `quillview://tab/${encodeURIComponent(tab.relativePath)}`,
            name: tab.fileName,
            mimeType: getMimeTypeForKind(tab.kind, tab.filePath),
          }));
          return { jsonrpc: '2.0', id, result: { resources } };
        }

        case 'resources/read': {
          const uri = params.uri;
          if (typeof uri !== 'string' || !uri.startsWith('quillview://tab/')) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: 'Invalid params: expected quillview://tab/<path> URI' },
            };
          }
          let relPath: string;
          try {
            relPath = decodeURIComponent(uri.slice('quillview://tab/'.length));
          } catch (err) {
            if (err instanceof URIError) {
              return {
                jsonrpc: '2.0',
                id,
                error: { code: -32602, message: 'Invalid resource URI encoding' },
              };
            }
            throw err;
          }
          const tab = this.appState
            .getTabs()
            .find((t) => t.relativePath === relPath || t.filePath === relPath);

          if (!tab) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32002, message: `Resource not found in open tabs: ${uri}` },
            };
          }

          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: getMimeTypeForKind(tab.kind, tab.filePath),
                  text: tab.content,
                },
              ],
            },
          };
        }

        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${req.method}` },
          };
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal error',
        },
      };
    }
  }

  private async executeTool(
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
    const finish = (ok: boolean, summary: string, payload: unknown) => {
      this.appState.recordMcpCall({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        tool: toolName,
        args,
        ok,
        summary,
      });
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
        ...(ok ? {} : { isError: true }),
      };
    };

    try {
      switch (toolName) {
        case 'get_open_files': {
          const payload = {
            workspaceRoot: this.appState.getWorkspaceRoot(),
            activeTabId: this.appState.getActiveTabId(),
            openFiles: this.appState.getTabs().map((t) => ({
              tabId: t.id,
              filePath: t.filePath,
              relativePath: t.relativePath,
              kind: t.kind,
              encoding: t.encoding,
              dirty: t.dirty,
              externallyModified: t.externallyModified,
            })),
          };
          return finish(true, `${payload.openFiles.length} open tab(s)`, payload);
        }

        case 'get_active_context': {
          const includeContent = args.includeContent === true;
          const activeTab = this.appState.getActiveTab();
          const comments = activeTab
            ? this.appState.getAnnotations({ filePath: activeTab.filePath })
            : [];
          const payload = {
            activeTab: activeTab
              ? {
                  tabId: activeTab.id,
                  filePath: activeTab.filePath,
                  relativePath: activeTab.relativePath,
                  fileName: activeTab.fileName,
                  kind: activeTab.kind,
                  language: activeTab.language,
                  encoding: activeTab.encoding,
                  lineEnding: activeTab.lineEnding,
                  dirty: activeTab.dirty,
                  externallyModified: activeTab.externallyModified,
                }
              : null,
            selection: activeTab?.selection ?? { type: 'none' },
            comments,
            ...(includeContent && activeTab ? { content: activeTab.content } : {}),
          };
          return finish(
            true,
            activeTab ? `Active: ${activeTab.relativePath}` : 'No active tab',
            payload,
          );
        }

        case 'get_comments': {
          const filePath = typeof args.filePath === 'string' ? args.filePath : undefined;
          const statusRaw = args.status;
          let status: 'open' | 'resolved' | undefined;
          if (statusRaw !== undefined) {
            if (statusRaw !== 'open' && statusRaw !== 'resolved') {
              return finish(false, 'Invalid status filter', {
                error: "status must be 'open' or 'resolved'",
              });
            }
            status = statusRaw;
          }
          if (filePath !== undefined && !this.appState.getWorkspaceRoot()) {
            return finish(false, 'Workspace root not set', {
              error: 'Workspace root is not set',
            });
          }
          const comments = this.appState.getAnnotations({ filePath, status });
          return finish(true, `${comments.length} comment(s)`, { comments });
        }

        case 'add_comment': {
          const workspaceRoot = this.appState.getWorkspaceRoot();
          const allowedRoots = this.appState.getSettings().mcpAllowedRoots;
          if (!workspaceRoot && allowedRoots.length === 0) {
            return finish(false, 'Workspace root not set', {
              error: 'Workspace root is not set',
            });
          }
          if (typeof args.filePath !== 'string' || !args.filePath.trim()) {
            return finish(false, 'Missing filePath', { error: 'filePath is required' });
          }
          if (typeof args.body !== 'string' || !args.body.trim()) {
            return finish(false, 'Missing body', { error: 'body must be a non-empty string' });
          }

          let severity: AnnotationSeverity = 'note';
          if (args.severity !== undefined) {
            if (
              typeof args.severity !== 'string' ||
              !VALID_SEVERITIES.has(args.severity as AnnotationSeverity)
            ) {
              return finish(false, 'Invalid severity', {
                error: 'severity must be one of fix, question, refactor, note',
              });
            }
            severity = args.severity as AnnotationSeverity;
          }

          const resolved = resolveSafeAllowedPath(workspaceRoot, allowedRoots, args.filePath);
          const canonicalPath = resolved.canonicalPath;
          const stat = await fs.promises.stat(canonicalPath);
          if (!stat.isFile()) {
            return finish(false, 'Target is not a file', {
              error: `Target is not a file: ${args.filePath}`,
            });
          }

          const openTab = this.appState.findTabByPath(canonicalPath);
          const kind = openTab?.kind ?? detectFileKind(canonicalPath);
          const relativePath =
            openTab?.relativePath ??
            (resolved.isExternal
              ? `[external]/${toWorkspaceRelativePath(resolved.matchedRoot, canonicalPath)}`
              : toWorkspaceRelativePath(resolved.matchedRoot, canonicalPath));

          const target = await this.resolveCommentTarget(
            resolved.matchedRoot,
            canonicalPath,
            kind,
            openTab?.content,
            args,
          );

          const created = this.appState.addAnnotation(
            {
              filePath: canonicalPath,
              relativePath,
              target,
              severity,
              body: args.body.trim(),
              author: 'mcp',
            },
            'ui',
          );

          const result = finish(true, `Comment added on ${relativePath}`, created);
          this.appState.emitMcpSync('comment-added');
          return result;
        }

        case 'open_file_tab': {
          const workspaceRoot = this.appState.getWorkspaceRoot();
          const allowedRoots = this.appState.getSettings().mcpAllowedRoots;
          if (!workspaceRoot && allowedRoots.length === 0) {
            return finish(false, 'Workspace root not set', {
              error: 'Workspace root is not set',
            });
          }
          if (typeof args.filePath !== 'string' || !args.filePath.trim()) {
            return finish(false, 'Missing filePath', { error: 'filePath is required' });
          }

          const openOpts = this.parseOpenTabOptions(args);
          const tab = await this.appState.openFile(args.filePath, openOpts, 'ui');
          const payload = {
            tabId: tab.id,
            relativePath: tab.relativePath,
            kind: tab.kind,
            encoding: tab.encoding,
            isExternal: Boolean(tab.isExternal),
            selection: tab.selection,
          };
          const result = finish(true, `Opened ${tab.relativePath}`, payload);
          this.appState.emitMcpSync('tab-opened', tab);
          return result;
        }

        case 'propose_file_edit': {
          if (typeof args.content !== 'string') {
            return finish(false, 'Missing content', {
              error: 'content must be a string',
            });
          }

          let targetTab = this.appState.getActiveTab();
          if (typeof args.filePath === 'string' && args.filePath.trim()) {
            const workspaceRoot = this.appState.getWorkspaceRoot();
            const allowedRoots = this.appState.getSettings().mcpAllowedRoots;
            if (!workspaceRoot && allowedRoots.length === 0) {
              return finish(false, 'Workspace root not set', {
                error: 'Workspace root is not set',
              });
            }
            targetTab = await this.appState.openFile(args.filePath.trim(), undefined, 'ui');
          }

          if (!targetTab) {
            return finish(false, 'No active tab', {
              error: 'No active file tab. Provide filePath or open a file in QuillView first.',
            });
          }

          const diff = computeLineDiff(targetTab.diskContent, args.content);
          this.appState.updateTabContent(targetTab.id, args.content);
          const updatedTab = this.appState.findTab(targetTab.id) ?? targetTab;
          const summaryNote =
            typeof args.summary === 'string' && args.summary.trim()
              ? ` (${args.summary.trim()})`
              : '';

          const payload = {
            tabId: updatedTab.id,
            relativePath: updatedTab.relativePath,
            dirty: updatedTab.dirty,
            savedToDisk: false,
            diffStats: diff.stats,
          };
          const result = finish(
            true,
            `Proposed edit on ${updatedTab.relativePath}: +${diff.stats.added}/-${diff.stats.removed}${summaryNote}`,
            payload,
          );
          this.appState.emitMcpSync('edit-proposed', updatedTab);
          return result;
        }

        case 'open_preview_tab': {
          if (typeof args.title !== 'string' || !args.title.trim()) {
            return finish(false, 'Missing title', {
              error: 'title must be a non-empty string',
            });
          }
          if (typeof args.content !== 'string') {
            return finish(false, 'Missing content', {
              error: 'content must be a string',
            });
          }
          const kindRaw = args.kind;
          let kind: FileKind | undefined;
          if (kindRaw !== undefined) {
            if (kindRaw !== 'markdown' && kindRaw !== 'csv' && kindRaw !== 'code') {
              return finish(false, 'Invalid kind', {
                error: "kind must be 'markdown', 'csv', or 'code'",
              });
            }
            kind = kindRaw;
          }
          const language =
            typeof args.language === 'string' && args.language.trim()
              ? (args.language.trim() as LanguageId)
              : undefined;
          const tabId =
            typeof args.tabId === 'string' && args.tabId.trim() ? args.tabId.trim() : undefined;

          const tab = this.appState.openPreviewTab({
            title: args.title.trim(),
            content: args.content,
            kind,
            language,
            tabId,
          });
          const payload = {
            tabId: tab.id,
            title: tab.fileName,
            relativePath: tab.relativePath,
            kind: tab.kind,
            isVirtual: true,
          };
          const result = finish(true, `Opened preview tab: ${tab.fileName}`, payload);
          this.appState.emitMcpSync('tab-opened', tab);
          return result;
        }

        default:
          return finish(false, `Unknown tool: ${toolName}`, {
            error: `Unknown tool: ${toolName}`,
          });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return finish(false, message, { error: message });
    }
  }

  private parseOptionalInt(
    value: unknown,
    field: string,
    min: number,
    minLabel: string = String(min),
  ): number | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
      throw new Error(`${field} must be an integer >= ${minLabel}`);
    }
    return value;
  }

  private async resolveCommentTarget(
    workspaceRoot: string,
    canonicalPath: string,
    kind: FileKind,
    openContent: string | undefined,
    args: Record<string, unknown>,
  ): Promise<AnnotationTarget> {
    const csvRow = this.parseOptionalInt(args.csvRow, 'csvRow', 0);
    const csvCol = this.parseOptionalInt(args.csvCol, 'csvCol', 0);
    const paragraphIndex = this.parseOptionalInt(args.paragraphIndex, 'paragraphIndex', 0);
    const startLine = this.parseOptionalInt(args.startLine, 'startLine', 1);
    const endLineInput = this.parseOptionalInt(
      args.endLine,
      'endLine',
      startLine ?? 1,
      startLine !== undefined ? 'startLine' : '1',
    );

    const hasCsv = csvRow !== undefined || csvCol !== undefined;
    const hasParagraph = paragraphIndex !== undefined;
    const hasLines = startLine !== undefined || endLineInput !== undefined;

    if (hasCsv) {
      const row = csvRow ?? 0;
      const col = csvCol ?? 0;
      const csvText =
        openContent ?? (await readWorkspaceFile(workspaceRoot, canonicalPath)).content;
      const table = parseCsv(csvText);
      const columnName = table.headers[col] ?? `Column ${col}`;
      return { kind: 'csv-cell', row, col, columnName };
    }

    if (hasParagraph) {
      return { kind: 'md-paragraph', paragraphIndex };
    }

    if (hasLines) {
      const resolvedStart = startLine ?? 1;
      const resolvedEnd = endLineInput ?? resolvedStart;
      return { kind: 'line-range', startLine: resolvedStart, endLine: resolvedEnd };
    }

    // Default fallback based on file kind
    if (kind === 'csv') {
      const csvText =
        openContent ?? (await readWorkspaceFile(workspaceRoot, canonicalPath)).content;
      const table = parseCsv(csvText);
      const columnName = table.headers[0] ?? 'Column 0';
      return { kind: 'csv-cell', row: 0, col: 0, columnName };
    }
    if (kind === 'markdown') {
      return { kind: 'md-paragraph', paragraphIndex: 0 };
    }
    return { kind: 'line-range', startLine: 1, endLine: 1 };
  }

  private parseOpenTabOptions(args: Record<string, unknown>) {
    const opts: {
      startLine?: number;
      endLine?: number;
      csvRow?: number;
      csvCol?: number;
    } = {};

    const csvRow = this.parseOptionalInt(args.csvRow, 'csvRow', 0);
    if (csvRow !== undefined) {
      opts.csvRow = csvRow;
    }
    const csvCol = this.parseOptionalInt(args.csvCol, 'csvCol', 0);
    if (csvCol !== undefined) {
      opts.csvCol = csvCol;
    }
    const startLine = this.parseOptionalInt(args.startLine, 'startLine', 1);
    if (startLine !== undefined) {
      opts.startLine = startLine;
    }
    const endLine = this.parseOptionalInt(
      args.endLine,
      'endLine',
      opts.startLine ?? 1,
      opts.startLine !== undefined ? 'startLine' : '1',
    );
    if (endLine !== undefined) {
      opts.endLine = endLine;
    }

    return Object.keys(opts).length > 0 ? opts : undefined;
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      let rejected = false;
      req.on('data', (chunk: Buffer) => {
        if (rejected) {
          return;
        }
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          rejected = true;
          reject(new Error('Request body exceeds maximum allowed size'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!rejected) {
          resolve(Buffer.concat(chunks).toString('utf-8'));
        }
      });
      req.on('error', (err) => {
        if (!rejected) {
          reject(err);
        }
      });
    });
  }

  private sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
    const json = JSON.stringify(body);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(json, 'utf-8'),
    });
    res.end(json);
  }
}
