import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { decodeText, detectEncoding, encodeText } from '../core/encoding';
import { detectLanguage } from '../core/highlighter';
import type { EncodingId, FileKind, LanguageId, LineEnding, WorkspaceNode } from '../core/types';

export const IGNORED_WORKSPACE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'release',
  '.venv',
]);

export interface ReadWorkspaceFileResult {
  filePath: string;
  relativePath: string;
  fileName: string;
  kind: FileKind;
  language: LanguageId;
  encoding: EncodingId;
  lineEnding: LineEnding;
  content: string;
  diskHash: string;
  bytes: Uint8Array;
}

export interface WriteWorkspaceFileOptions {
  forceLossy?: boolean;
  onBeforeWrite?: (canonicalPath: string, hash: string) => void;
}

export type WriteWorkspaceFileResult =
  | {
      ok: true;
      filePath: string;
      relativePath: string;
      diskHash: string;
      encoding: EncodingId;
      lineEnding: LineEnding;
      writtenContent: string;
    }
  | {
      ok: false;
      lossy: true;
      unmappable: string[];
    };

export function sha256Hex(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export function normalizePathForCompare(p: string): string {
  const normalized = path.resolve(p);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function isInsideRoot(canonicalRoot: string, canonicalTarget: string): boolean {
  const normRoot = normalizePathForCompare(canonicalRoot);
  const normTarget = normalizePathForCompare(canonicalTarget);
  if (normTarget === normRoot) {
    return true;
  }
  const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
  return normTarget.startsWith(prefix);
}

function resolveWithExistingAncestor(absPath: string): string {
  if (fs.existsSync(absPath)) {
    return fs.realpathSync(absPath);
  }
  const missingSegments: string[] = [];
  let cursor = absPath;
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      return absPath;
    }
    missingSegments.unshift(path.basename(cursor));
    cursor = parent;
  }
  const realBase = fs.realpathSync(cursor);
  return path.join(realBase, ...missingSegments);
}

/**
 * Resolves `targetPath` relative to `workspaceRoot` (or validates an absolute path)
 * using realpath canonicalization and strictly rejects any traversal outside `workspaceRoot`.
 */
export function resolveSafeWorkspacePath(workspaceRoot: string, targetPath: string): string {
  if (!workspaceRoot || typeof workspaceRoot !== 'string') {
    throw new Error('Workspace root is not set');
  }
  if (!targetPath || typeof targetPath !== 'string') {
    throw new Error('Target path must be a non-empty string');
  }

  const canonicalRoot = fs.realpathSync(path.resolve(workspaceRoot));
  const candidate = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(canonicalRoot, targetPath);

  const canonicalTarget = resolveWithExistingAncestor(candidate);

  if (!isInsideRoot(canonicalRoot, canonicalTarget)) {
    throw new Error(`Path escapes workspace boundary: ${targetPath}`);
  }

  return canonicalTarget;
}

export interface ResolvedAllowedPath {
  canonicalPath: string;
  matchedRoot: string;
  isExternal: boolean;
}

/**
 * Resolves `targetPath` against either the primary workspace root or any configured
 * external allowed root directories (strictly canonicalized via realpath).
 */
export function resolveSafeAllowedPath(
  primaryRoot: string | null,
  allowedRoots: readonly string[],
  targetPath: string,
): ResolvedAllowedPath {
  if (!targetPath || typeof targetPath !== 'string') {
    throw new Error('Target path must be a non-empty string');
  }

  if (primaryRoot) {
    try {
      const canonicalRoot = fs.realpathSync(path.resolve(primaryRoot));
      const canonicalPath = resolveSafeWorkspacePath(canonicalRoot, targetPath);
      return { canonicalPath, matchedRoot: canonicalRoot, isExternal: false };
    } catch {
      // Fall through to allowed external roots only for absolute paths
    }
  }

  if (path.isAbsolute(targetPath) && allowedRoots.length > 0) {
    const candidate = path.resolve(targetPath);
    const canonicalTarget = resolveWithExistingAncestor(candidate);
    for (const rawRoot of allowedRoots) {
      if (!rawRoot || !rawRoot.trim()) {
        continue;
      }
      try {
        const resolvedRoot = path.resolve(rawRoot.trim());
        if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
          continue;
        }
        const canonicalRoot = fs.realpathSync(resolvedRoot);
        if (isInsideRoot(canonicalRoot, canonicalTarget)) {
          return { canonicalPath: canonicalTarget, matchedRoot: canonicalRoot, isExternal: true };
        }
      } catch {
        // Ignore invalid or inaccessible allowed root entries
      }
    }
  }

  if (!primaryRoot && allowedRoots.length === 0) {
    throw new Error('Workspace root is not set');
  }
  throw new Error(`Path escapes workspace and allowed roots boundary: ${targetPath}`);
}

export function toWorkspaceRelativePath(workspaceRoot: string, canonicalPath: string): string {
  const canonicalRoot = fs.realpathSync(path.resolve(workspaceRoot));
  const rel = path.relative(canonicalRoot, canonicalPath);
  return rel.split(path.sep).join('/');
}

export function detectFileKind(filePath: string): FileKind {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.md' || ext === '.markdown' || ext === '.mdx') {
    return 'markdown';
  }
  if (ext === '.csv') {
    return 'csv';
  }
  return 'code';
}

export async function buildWorkspaceTree(workspaceRoot: string): Promise<WorkspaceNode[]> {
  const canonicalRoot = fs.realpathSync(path.resolve(workspaceRoot));
  const visitedRealDirs = new Set<string>([normalizePathForCompare(canonicalRoot)]);

  async function walk(dirPath: string): Promise<WorkspaceNode[]> {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
    const nodes: WorkspaceNode[] = [];

    for (const entry of entries) {
      if (IGNORED_WORKSPACE_DIRS.has(entry.name)) {
        continue;
      }

      const fullPath = path.join(dirPath, entry.name);
      let canonicalEntry: string;
      let stat: fs.Stats;
      try {
        canonicalEntry = fs.realpathSync(fullPath);
        if (!isInsideRoot(canonicalRoot, canonicalEntry)) {
          continue;
        }
        stat = await fs.promises.stat(canonicalEntry);
      } catch {
        continue;
      }

      const relativePath = path.relative(canonicalRoot, canonicalEntry).split(path.sep).join('/');

      if (stat.isDirectory()) {
        const dirKey = normalizePathForCompare(canonicalEntry);
        if (visitedRealDirs.has(dirKey)) {
          continue;
        }
        visitedRealDirs.add(dirKey);
        const children = await walk(canonicalEntry);
        nodes.push({
          name: entry.name,
          path: canonicalEntry,
          relativePath,
          isDirectory: true,
          children,
        });
      } else if (stat.isFile()) {
        nodes.push({
          name: entry.name,
          path: canonicalEntry,
          relativePath,
          isDirectory: false,
          kind: detectFileKind(canonicalEntry),
        });
      }
    }

    nodes.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) {
        return a.isDirectory ? -1 : 1;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return nodes;
  }

  return walk(canonicalRoot);
}

export async function readWorkspaceFile(
  workspaceRoot: string,
  targetPath: string,
  forcedEncoding?: EncodingId,
): Promise<ReadWorkspaceFileResult> {
  const canonicalPath = resolveSafeWorkspacePath(workspaceRoot, targetPath);
  const stat = await fs.promises.stat(canonicalPath);
  if (!stat.isFile()) {
    throw new Error(`Target is not a file: ${targetPath}`);
  }

  const rawBuffer = await fs.promises.readFile(canonicalPath);
  const bytes = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
  const diskHash = sha256Hex(bytes);

  const detected = detectEncoding(bytes);
  const chosenEncoding = forcedEncoding ?? detected.encoding;
  const decoded = decodeText(bytes, chosenEncoding);

  const relativePath = toWorkspaceRelativePath(workspaceRoot, canonicalPath);
  const kind = detectFileKind(canonicalPath);
  const language: LanguageId = kind === 'markdown' ? 'markdown' : detectLanguage(canonicalPath);

  return {
    filePath: canonicalPath,
    relativePath,
    fileName: path.basename(canonicalPath),
    kind,
    language,
    encoding: decoded.encoding,
    lineEnding: decoded.lineEnding,
    content: decoded.text,
    diskHash,
    bytes,
  };
}

export async function writeWorkspaceFile(
  workspaceRoot: string,
  targetPath: string,
  content: string,
  encoding: EncodingId,
  lineEnding: LineEnding,
  options?: WriteWorkspaceFileOptions,
): Promise<WriteWorkspaceFileResult> {
  const canonicalPath = resolveSafeWorkspacePath(workspaceRoot, targetPath);
  const forceLossy = options?.forceLossy === true;

  // Check encoding cleanly without crashing; enforce strict gate unless forceLossy is true
  const encoded = encodeText(content, encoding, { strict: false, lineEnding });
  if (encoded.lossy && !forceLossy) {
    return {
      ok: false,
      lossy: true,
      unmappable: encoded.unmappable,
    };
  }

  const diskHash = sha256Hex(encoded.bytes);
  options?.onBeforeWrite?.(canonicalPath, diskHash);

  await fs.promises.mkdir(path.dirname(canonicalPath), { recursive: true });
  await fs.promises.writeFile(canonicalPath, encoded.bytes);

  // Normalize written content to match exact line endings and any lossy replacement
  const decodedBack = decodeText(encoded.bytes, encoding);

  return {
    ok: true,
    filePath: canonicalPath,
    relativePath: toWorkspaceRelativePath(workspaceRoot, canonicalPath),
    diskHash,
    encoding,
    lineEnding,
    writtenContent: decodedBack.text,
  };
}
