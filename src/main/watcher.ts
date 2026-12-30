import fs from 'node:fs';
import path from 'node:path';
import {
  IGNORED_WORKSPACE_DIRS,
  normalizePathForCompare,
  resolveSafeWorkspacePath,
  sha256Hex,
} from './fileService';

export interface ExternalFileBytesEvent {
  filePath: string;
  bytes: Uint8Array;
  diskHash: string;
}

export interface WorkspaceWatcherOptions {
  debounceMs?: number;
  treeDebounceMs?: number;
  getKnownDiskHash?: (canonicalPath: string) => string | undefined;
  onFileChange: (event: ExternalFileBytesEvent) => void;
  onTreeChange?: () => void;
  onError?: (err: Error) => void;
}

interface SelfWriteEntry {
  hash: string;
  expiresAt: number;
}

export class WorkspaceWatcher {
  private readonly canonicalRoot: string;
  private readonly debounceMs: number;
  private readonly treeDebounceMs: number;
  private readonly options: WorkspaceWatcherOptions;

  private readonly watchers: fs.FSWatcher[] = [];
  private readonly watchedDirs = new Set<string>();
  private readonly fileTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly selfWrites = new Map<string, SelfWriteEntry>();
  private treeTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private recursiveMode = true;

  constructor(workspaceRoot: string, options: WorkspaceWatcherOptions) {
    this.canonicalRoot = fs.realpathSync(path.resolve(workspaceRoot));
    this.debounceMs = options.debounceMs ?? 120;
    this.treeDebounceMs = options.treeDebounceMs ?? 200;
    this.options = options;
    this.start();
  }

  public markSelfWrite(canonicalPath: string, hash: string, ttlMs = 1500): void {
    const key = normalizePathForCompare(canonicalPath);
    this.selfWrites.set(key, {
      hash,
      expiresAt: Date.now() + ttlMs,
    });
  }

  public close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;

    for (const timer of this.fileTimers.values()) {
      clearTimeout(timer);
    }
    this.fileTimers.clear();

    if (this.treeTimer) {
      clearTimeout(this.treeTimer);
      this.treeTimer = null;
    }

    this.selfWrites.clear();
    this.watchedDirs.clear();

    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // ignore close errors
      }
    }
    this.watchers.length = 0;
  }

  private start(): void {
    try {
      const rootWatcher = fs.watch(
        this.canonicalRoot,
        { recursive: true },
        (eventType, filename) => {
          this.handleWatchEvent(this.canonicalRoot, eventType, filename);
        },
      );
      rootWatcher.on('error', (err) => {
        if (!this.closed) {
          this.options.onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      });
      this.watchers.push(rootWatcher);
      this.recursiveMode = true;
    } catch {
      // Fallback for platforms/filesystems without recursive fs.watch support
      this.recursiveMode = false;
      this.watchDirectoryTreeFallback(this.canonicalRoot);
    }
  }

  private watchDirectoryTreeFallback(dirPath: string): void {
    if (this.closed) {
      return;
    }
    const dirKey = normalizePathForCompare(dirPath);
    if (this.watchedDirs.has(dirKey)) {
      return;
    }
    this.watchedDirs.add(dirKey);

    try {
      const watcher = fs.watch(dirPath, (eventType, filename) => {
        this.handleWatchEvent(dirPath, eventType, filename);
      });
      watcher.on('error', (err) => {
        if (!this.closed) {
          this.options.onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      });
      this.watchers.push(watcher);
    } catch {
      return;
    }

    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        if (IGNORED_WORKSPACE_DIRS.has(entry.name)) {
          continue;
        }
        if (entry.isDirectory()) {
          this.watchDirectoryTreeFallback(path.join(dirPath, entry.name));
        }
      }
    } catch {
      // ignore unreadable directories
    }
  }

  private hasIgnoredSegment(relPath: string): boolean {
    const parts = relPath.split(/[\\/]+/).filter(Boolean);
    return parts.some((part) => IGNORED_WORKSPACE_DIRS.has(part));
  }

  private handleWatchEvent(
    baseDir: string,
    eventType: string,
    filename: string | Buffer | null,
  ): void {
    if (this.closed) {
      return;
    }

    if (!filename) {
      this.scheduleTreeChange();
      return;
    }

    const nameStr = filename.toString();
    const candidate = path.resolve(baseDir, nameStr);
    const relFromRoot = path.relative(this.canonicalRoot, candidate);
    if (relFromRoot.startsWith('..') || this.hasIgnoredSegment(relFromRoot)) {
      return;
    }

    if (eventType === 'rename') {
      this.scheduleTreeChange();
    }

    const key = normalizePathForCompare(candidate);
    const existing = this.fileTimers.get(key);
    if (existing) {
      clearTimeout(existing);
    }

    const timer = setTimeout(() => {
      this.fileTimers.delete(key);
      void this.inspectChangedTarget(candidate);
    }, this.debounceMs);

    this.fileTimers.set(key, timer);
  }

  private scheduleTreeChange(): void {
    if (this.closed || !this.options.onTreeChange) {
      return;
    }
    if (this.treeTimer) {
      clearTimeout(this.treeTimer);
    }
    this.treeTimer = setTimeout(() => {
      this.treeTimer = null;
      if (!this.closed) {
        this.options.onTreeChange?.();
      }
    }, this.treeDebounceMs);
  }

  private async inspectChangedTarget(candidate: string): Promise<void> {
    if (this.closed) {
      return;
    }

    let canonicalPath: string;
    try {
      canonicalPath = resolveSafeWorkspacePath(this.canonicalRoot, candidate);
    } catch {
      return;
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(canonicalPath);
    } catch {
      // File or directory was deleted/moved
      this.scheduleTreeChange();
      return;
    }

    if (stat.isDirectory()) {
      if (!this.recursiveMode) {
        this.watchDirectoryTreeFallback(canonicalPath);
      }
      this.scheduleTreeChange();
      return;
    }

    if (!stat.isFile()) {
      return;
    }

    let rawBuffer: Buffer;
    try {
      rawBuffer = await fs.promises.readFile(canonicalPath);
    } catch {
      return;
    }

    const bytes = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
    const diskHash = sha256Hex(bytes);
    const key = normalizePathForCompare(canonicalPath);

    const selfWrite = this.selfWrites.get(key);
    if (selfWrite) {
      if (Date.now() <= selfWrite.expiresAt && selfWrite.hash === diskHash) {
        return;
      }
      if (Date.now() > selfWrite.expiresAt) {
        this.selfWrites.delete(key);
      }
    }

    const knownHash = this.options.getKnownDiskHash?.(canonicalPath);
    if (knownHash && knownHash === diskHash) {
      return;
    }

    this.options.onFileChange({
      filePath: canonicalPath,
      bytes,
      diskHash,
    });
  }
}
