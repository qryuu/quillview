#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

interface StdioBridgeArgs {
  url?: string;
  userDataDir?: string;
}

interface DiscoveryPayload {
  pid?: number;
  endpointUrl?: string;
  port?: number;
  authToken?: string;
}

interface ResolvedEndpoint {
  endpointUrl: string;
  authToken?: string;
}

interface JsonRpcPartial {
  id?: string | number | null;
}

function parseArgs(argv: string[]): StdioBridgeArgs {
  const args: StdioBridgeArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--url' && i + 1 < argv.length) {
      args.url = argv[++i];
    } else if (arg.startsWith('--url=')) {
      args.url = arg.slice('--url='.length);
    } else if (arg === '--user-data-dir' && i + 1 < argv.length) {
      args.userDataDir = argv[++i];
    } else if (arg.startsWith('--user-data-dir=')) {
      args.userDataDir = arg.slice('--user-data-dir='.length);
    }
  }
  return args;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // EPERM means the process exists but we lack signal permission
    return code === 'EPERM';
  }
}

function getCandidateDiscoveryPaths(explicitUserDataDir?: string): string[] {
  if (explicitUserDataDir) {
    return [path.join(path.resolve(explicitUserDataDir), 'mcp-endpoint.json')];
  }
  if (process.env.QUILLVIEW_USER_DATA_DIR) {
    return [path.join(path.resolve(process.env.QUILLVIEW_USER_DATA_DIR), 'mcp-endpoint.json')];
  }

  const appNames = ['quillview', 'QuillView'];
  let baseDir: string;
  if (process.platform === 'win32') {
    baseDir = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  } else if (process.platform === 'darwin') {
    baseDir = path.join(os.homedir(), 'Library', 'Application Support');
  } else {
    baseDir = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  }

  return appNames.map((name) => path.join(baseDir, name, 'mcp-endpoint.json'));
}

function resolveEndpoint(cliArgs: StdioBridgeArgs): ResolvedEndpoint | null {
  const envToken = process.env.QUILLVIEW_MCP_AUTH_TOKEN?.trim() || undefined;

  if (cliArgs.url && cliArgs.url.trim()) {
    return { endpointUrl: cliArgs.url.trim(), authToken: envToken };
  }
  if (process.env.QUILLVIEW_MCP_URL && process.env.QUILLVIEW_MCP_URL.trim()) {
    return { endpointUrl: process.env.QUILLVIEW_MCP_URL.trim(), authToken: envToken };
  }

  const candidates = getCandidateDiscoveryPaths(cliArgs.userDataDir);
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) {
        continue;
      }
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as DiscoveryPayload;
      if (
        typeof parsed.pid === 'number' &&
        isPidAlive(parsed.pid) &&
        typeof parsed.endpointUrl === 'string' &&
        parsed.endpointUrl.trim()
      ) {
        return {
          endpointUrl: parsed.endpointUrl.trim(),
          authToken: envToken ?? (typeof parsed.authToken === 'string' ? parsed.authToken.trim() || undefined : undefined),
        };
      }
    } catch {
      // Ignore unreadable or malformed discovery file and continue checking
    }
  }

  return null;
}

function postJsonRpc(
  endpointUrl: string,
  payload: string,
  authToken?: string,
  timeoutMs = 15000,
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(endpointUrl);
    const transport = parsedUrl.protocol === 'https:' ? https : http;
    const bodyBuffer = Buffer.from(payload, 'utf-8');
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Content-Length': bodyBuffer.length,
    };
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }

    const req = transport.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port,
        path: parsedUrl.pathname + parsedUrl.search,
        method: 'POST',
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error('MCP HTTP request timed out'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.write(bodyBuffer);
    req.end();
  });
}

function writeStdoutLine(obj: unknown): void {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function extractRequestId(rawLine: string): { hasId: boolean; id: string | number | null } {
  try {
    const parsed = JSON.parse(rawLine) as JsonRpcPartial;
    if (parsed && typeof parsed === 'object' && parsed.id !== undefined && parsed.id !== null) {
      return { hasId: true, id: parsed.id };
    }
  } catch {
    // Parse errors still warrant a response with id: null
    return { hasId: true, id: null };
  }
  return { hasId: false, id: null };
}

async function handleLine(line: string, cliArgs: StdioBridgeArgs): Promise<void> {
  const trimmed = line.trim();
  if (!trimmed) {
    return;
  }

  const { hasId, id } = extractRequestId(trimmed);
  const resolved = resolveEndpoint(cliArgs);

  if (!resolved) {
    if (hasId) {
      writeStdoutLine({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32000,
          message: 'QuillView MCP endpoint unreachable (app not running or stale discovery file)',
        },
      });
    }
    return;
  }

  try {
    const response = await postJsonRpc(resolved.endpointUrl, trimmed, resolved.authToken);
    if (response.statusCode === 202 || !response.body.trim()) {
      return;
    }

    if (response.statusCode >= 400) {
      if (hasId) {
        writeStdoutLine({
          jsonrpc: '2.0',
          id,
          error: {
            code: -32000,
            message: `QuillView MCP HTTP error ${response.statusCode}`,
          },
        });
      }
      return;
    }

    // Re-serialize or validate single-line JSON-RPC output
    const parsedResp = JSON.parse(response.body);
    writeStdoutLine(parsedResp);
  } catch {
    if (hasId) {
      writeStdoutLine({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32000,
          message: 'QuillView MCP endpoint unreachable (connection refused or timed out)',
        },
      });
    }
  }
}

function main(): void {
  const cliArgs = parseArgs(process.argv.slice(2));
  let buffer = '';
  let inFlight = 0;
  let stdinEnded = false;

  const maybeExit = () => {
    if (stdinEnded && inFlight === 0) {
      process.exit(0);
    }
  };

  process.stdin.setEncoding('utf-8');

  process.stdin.on('data', (chunk: string) => {
    buffer += chunk;
    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      if (line.trim()) {
        inFlight++;
        void handleLine(line, cliArgs).finally(() => {
          inFlight--;
          maybeExit();
        });
      }
      newlineIndex = buffer.indexOf('\n');
    }
  });

  process.stdin.on('end', () => {
    stdinEnded = true;
    const remaining = buffer.trim();
    buffer = '';
    if (remaining) {
      inFlight++;
      void handleLine(remaining, cliArgs).finally(() => {
        inFlight--;
        maybeExit();
      });
    } else {
      maybeExit();
    }
  });
}

main();
