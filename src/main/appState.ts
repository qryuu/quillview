import fs from 'node:fs';
import path from 'node:path';
import { executeAiAction } from '../core/aiAction';
import { createAnnotation } from '../core/annotations';
import { parseCsv } from '../core/csv';
import { decodeText, detectEncoding, encodeText } from '../core/encoding';
import { detectLanguage } from '../core/highlighter';
import type {
  AiActionRequest,
  AiActionResult,
  Annotation,
  AppSettings,
  EncodingId,
  FileKind,
  LanguageId,
  McpStatus,
  McpToolCallLog,
  SelectionState,
  TabState,
  WorkspaceNode,
} from '../core/types';
import type {
  ConvertEncodingResult,
  ExternalFileChangeEvent,
  McpStateSyncEvent,
  NewAnnotationInput,
  OpenFileOptions,
  SaveFileOptions,
  SaveFileResult,
  WorkspaceStateSnapshot,
} from '../shared/ipc';
import {
  buildWorkspaceTree,
  detectFileKind,
  normalizePathForCompare,
  readWorkspaceFile,
  resolveSafeAllowedPath,
  resolveSafeWorkspacePath,
  toWorkspaceRelativePath,
  writeWorkspaceFile,
} from './fileService';
import type { SettingsManager } from './settings';
import { WorkspaceWatcher } from './watcher';

export interface AppStateManagerOptions {
  settingsManager: SettingsManager;
  enableWatcher?: boolean;
  watcherDebounceMs?: number;
  onExternalFileChange?: (event: ExternalFileChangeEvent) => void;
  onWorkspaceTreeChanged?: (tree: WorkspaceNode[]) => void;
  onStateSyncedFromMcp?: (event: McpStateSyncEvent) => void;
}

const MAX_RECENT_MCP_CALLS = 50;

export class AppStateManager {
  private readonly settingsManager: SettingsManager;
  private readonly enableWatcher: boolean;
  private readonly watcherDebounceMs?: number;

  public onExternalFileChange?: (event: ExternalFileChangeEvent) => void;
  public onWorkspaceTreeChanged?: (tree: WorkspaceNode[]) => void;
  public onStateSyncedFromMcp?: (event: McpStateSyncEvent) => void;

  private workspaceRoot: string | null = null;
  private tree: WorkspaceNode[] = [];
  private tabs: TabState[] = [];
  private activeTabId: string | null = null;
  private annotations: Annotation[] = [];
  private watcher: WorkspaceWatcher | null = null;
  private mcpStatus: McpStatus = {
    running: false,
    host: '127.0.0.1',
    port: 0,
    endpointUrl: '',
    recentCalls: [],
  };

  constructor(options: AppStateManagerOptions) {
    this.settingsManager = options.settingsManager;
    this.enableWatcher = options.enableWatcher ?? true;
    this.watcherDebounceMs = options.watcherDebounceMs;
    this.onExternalFileChange = options.onExternalFileChange;
    this.onWorkspaceTreeChanged = options.onWorkspaceTreeChanged;
    this.onStateSyncedFromMcp = options.onStateSyncedFromMcp;
  }

  public getWorkspaceRoot(): string | null {
    return this.workspaceRoot;
  }

  public getTabs(): TabState[] {
    return this.tabs;
  }

  public getActiveTabId(): string | null {
    return this.activeTabId;
  }

  public getActiveTab(): TabState | null {
    if (!this.activeTabId) {
      return null;
    }
    return this.findTab(this.activeTabId) ?? null;
  }

  public getAnnotations(filter?: {
    filePath?: string;
    status?: 'open' | 'resolved';
  }): Annotation[] {
    let list = this.annotations;
    if (filter?.filePath && this.workspaceRoot) {
      const canonical = resolveSafeWorkspacePath(this.workspaceRoot, filter.filePath);
      const targetKey = normalizePathForCompare(canonical);
      list = list.filter((a) => normalizePathForCompare(a.filePath) === targetKey);
    }
    if (filter?.status) {
      list = list.filter((a) => a.status === filter.status);
    }
    return list;
  }

  public getSettings(): AppSettings {
    return this.settingsManager.getSettings();
  }

  public async saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
    return this.settingsManager.saveSettings(partial);
  }

  public getMcpStatus(): McpStatus {
    return {
      ...this.mcpStatus,
      recentCalls: [...this.mcpStatus.recentCalls],
    };
  }

  public setMcpRunningState(running: boolean, port: number): void {
    this.mcpStatus = {
      ...this.mcpStatus,
      running,
      host: '127.0.0.1',
      port,
      endpointUrl: running && port > 0 ? `http://127.0.0.1:${port}/mcp` : '',
    };
  }

  public recordMcpCall(entry: McpToolCallLog): void {
    this.mcpStatus.recentCalls = [entry, ...this.mcpStatus.recentCalls].slice(
      0,
      MAX_RECENT_MCP_CALLS,
    );
  }

  public emitMcpSync(
    eventType: McpStateSyncEvent['eventType'],
    tab?: TabState,
  ): void {
    this.onStateSyncedFromMcp?.({
      eventType,
      tab,
      activeTabId: this.activeTabId,
      annotations: this.annotations,
      mcpStatus: this.getMcpStatus(),
    });
  }

  public getWorkspaceState(): WorkspaceStateSnapshot {
    return {
      rootPath: this.workspaceRoot,
      tree: this.tree,
      tabs: this.tabs,
      activeTabId: this.activeTabId,
      annotations: this.annotations,
      mcpStatus: this.getMcpStatus(),
      settings: this.getSettings(),
    };
  }

  public async setWorkspace(rootPath: string): Promise<{ rootPath: string; tree: WorkspaceNode[] }> {
    const resolved = path.resolve(rootPath);
    const stat = await fs.promises.stat(resolved);
    if (!stat.isDirectory()) {
      throw new Error(`Workspace path is not a directory: ${rootPath}`);
    }
    const canonicalRoot = fs.realpathSync(resolved);

    this.closeWatcher();

    this.workspaceRoot = canonicalRoot;
    this.tabs = [];
    this.activeTabId = null;
    this.annotations = [];
    this.tree = await buildWorkspaceTree(canonicalRoot);

    if (this.enableWatcher) {
      this.watcher = new WorkspaceWatcher(canonicalRoot, {
        debounceMs: this.watcherDebounceMs,
        getKnownDiskHash: (canonicalPath) => this.findTabByPath(canonicalPath)?.diskHash,
        onFileChange: ({ filePath, bytes, diskHash }) => {
          this.handleExternalFileChange(filePath, bytes, diskHash);
        },
        onTreeChange: () => {
          void this.refreshTree();
        },
      });
    }

    return { rootPath: canonicalRoot, tree: this.tree };
  }

  public async refreshTree(): Promise<WorkspaceNode[]> {
    if (!this.workspaceRoot) {
      return [];
    }
    this.tree = await buildWorkspaceTree(this.workspaceRoot);
    this.onWorkspaceTreeChanged?.(this.tree);
    return this.tree;
  }

  public async openFile(
    filePath: string,
    options?: OpenFileOptions,
    source: 'ui' | 'mcp' = 'ui',
  ): Promise<TabState> {
    const allowedRoots = this.getSettings().mcpAllowedRoots;
    const resolved = resolveSafeAllowedPath(this.workspaceRoot, allowedRoots, filePath);
    const { canonicalPath, matchedRoot, isExternal } = resolved;
    const existing = this.findTabByPath(canonicalPath);

    if (existing) {
      // Preserve unsaved dirty buffer, diskContent, previousDiskContent, and encoding!
      this.activeTabId = existing.id;
      const selection = this.buildSelectionFromOptions(existing, options);
      if (selection) {
        existing.selection = selection;
      }
      if (source === 'mcp') {
        this.onStateSyncedFromMcp?.({
          eventType: 'tab-opened',
          tab: existing,
          activeTabId: this.activeTabId,
          annotations: this.annotations,
          mcpStatus: this.getMcpStatus(),
        });
      }
      return existing;
    }

    const loaded = await readWorkspaceFile(matchedRoot, canonicalPath);
    const relativePath = isExternal
      ? `[external]/${loaded.relativePath}`
      : loaded.relativePath;
    const newTab: TabState = {
      id: loaded.filePath,
      filePath: loaded.filePath,
      relativePath,
      fileName: loaded.fileName,
      kind: loaded.kind,
      language: loaded.language,
      encoding: loaded.encoding,
      lineEnding: loaded.lineEnding,
      content: loaded.content,
      diskContent: loaded.content,
      previousDiskContent: null,
      diskHash: loaded.diskHash,
      dirty: false,
      externallyModified: false,
      isExternal,
      selection: { type: 'none' },
    };

    const selection = this.buildSelectionFromOptions(newTab, options);
    if (selection) {
      newTab.selection = selection;
    }

    this.tabs.push(newTab);
    this.activeTabId = newTab.id;

    if (source === 'mcp') {
      this.onStateSyncedFromMcp?.({
        eventType: 'tab-opened',
        tab: newTab,
        activeTabId: this.activeTabId,
        annotations: this.annotations,
        mcpStatus: this.getMcpStatus(),
      });
    }

    return newTab;
  }

  public openPreviewTab(input: {
    title: string;
    content: string;
    kind?: FileKind;
    language?: LanguageId;
    tabId?: string;
  }): TabState {
    const cleanTitle = input.title.trim() || 'Preview.md';
    const safeSlug = (input.tabId?.trim() || cleanTitle)
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 80);
    const virtualId = `virtual://${safeSlug || 'preview'}`;
    const kind: FileKind = input.kind ?? detectFileKind(cleanTitle);
    const language: LanguageId =
      input.language ?? (kind === 'markdown' ? 'markdown' : detectLanguage(cleanTitle));

    const existing = this.findTab(virtualId);
    if (existing) {
      existing.fileName = cleanTitle;
      existing.relativePath = `[preview]/${cleanTitle}`;
      existing.kind = kind;
      existing.language = language;
      existing.previousDiskContent = existing.content;
      existing.content = input.content;
      existing.diskContent = input.content;
      existing.dirty = false;
      existing.isVirtual = true;
      this.activeTabId = existing.id;
      return existing;
    }

    const tab: TabState = {
      id: virtualId,
      filePath: virtualId,
      relativePath: `[preview]/${cleanTitle}`,
      fileName: cleanTitle,
      kind,
      language,
      encoding: 'utf-8',
      lineEnding: 'LF',
      content: input.content,
      diskContent: input.content,
      previousDiskContent: null,
      diskHash: '',
      dirty: false,
      externallyModified: false,
      isVirtual: true,
      selection: { type: 'none' },
    };

    this.tabs.push(tab);
    this.activeTabId = tab.id;
    return tab;
  }

  public closeTab(tabId: string): void {
    const idx = this.tabs.findIndex((t) => this.isSameTab(t, tabId));
    if (idx === -1) {
      return;
    }
    const [removed] = this.tabs.splice(idx, 1);
    if (this.activeTabId && this.isSameTab(removed, this.activeTabId)) {
      const next = this.tabs[idx] ?? this.tabs[idx - 1] ?? null;
      this.activeTabId = next ? next.id : null;
    }
  }

  public setActiveTab(tabId: string): void {
    const tab = this.requireTab(tabId);
    this.activeTabId = tab.id;
  }

  public updateTabContent(tabId: string, content: string): void {
    const tab = this.requireTab(tabId);
    tab.content = content;
    tab.dirty = content !== tab.diskContent;
  }

  public updateTabSelection(tabId: string, selection: SelectionState): void {
    const tab = this.requireTab(tabId);
    tab.selection = selection;
  }

  public async saveFile(tabId: string, options?: SaveFileOptions): Promise<SaveFileResult> {
    const tab = this.requireTab(tabId);
    if (tab.isVirtual) {
      return { ok: false, error: 'Virtual preview tab must be saved with Save As' };
    }

    const contentToSave = options?.content ?? tab.content;
    const encodingToSave = options?.encoding ?? tab.encoding;
    const lineEndingToSave = options?.lineEnding ?? tab.lineEnding;

    try {
      const resolved = resolveSafeAllowedPath(
        this.workspaceRoot,
        this.getSettings().mcpAllowedRoots,
        tab.filePath,
      );
      const result = await writeWorkspaceFile(
        resolved.matchedRoot,
        resolved.canonicalPath,
        contentToSave,
        encodingToSave,
        lineEndingToSave,
        {
          forceLossy: options?.forceLossy,
          onBeforeWrite: (canonicalPath, hash) => {
            this.watcher?.markSelfWrite(canonicalPath, hash, 1500);
          },
        },
      );

      if (!result.ok) {
        return {
          ok: false,
          lossy: true,
          unmappable: result.unmappable,
        };
      }

      tab.content = result.writtenContent;
      tab.diskContent = result.writtenContent;
      tab.previousDiskContent = null;
      tab.diskHash = result.diskHash;
      tab.encoding = result.encoding;
      tab.lineEnding = result.lineEnding;
      tab.dirty = false;
      tab.externallyModified = false;

      return { ok: true, tab };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async saveFileToPath(
    tabId: string,
    destinationPath: string,
    options?: SaveFileOptions,
  ): Promise<SaveFileResult> {
    const tab = this.requireTab(tabId);
    const absDest = path.resolve(destinationPath);
    const destDir = path.dirname(absDest);
    const contentToSave = options?.content ?? tab.content;
    const encodingToSave = options?.encoding ?? tab.encoding;
    const lineEndingToSave = options?.lineEnding ?? tab.lineEnding;

    try {
      await fs.promises.mkdir(destDir, { recursive: true });
      const result = await writeWorkspaceFile(
        destDir,
        absDest,
        contentToSave,
        encodingToSave,
        lineEndingToSave,
        {
          forceLossy: options?.forceLossy,
          onBeforeWrite: (canonicalPath, hash) => {
            this.watcher?.markSelfWrite(canonicalPath, hash, 1500);
          },
        },
      );

      if (!result.ok) {
        return {
          ok: false,
          lossy: true,
          unmappable: result.unmappable,
        };
      }

      const oldId = tab.id;
      let isExternal = true;
      let relativePath = `[external]/${path.basename(result.filePath)}`;
      if (this.workspaceRoot) {
        try {
          resolveSafeWorkspacePath(this.workspaceRoot, result.filePath);
          isExternal = false;
          relativePath = toWorkspaceRelativePath(this.workspaceRoot, result.filePath);
        } catch {
          isExternal = true;
        }
      }

      tab.id = result.filePath;
      tab.filePath = result.filePath;
      tab.fileName = path.basename(result.filePath);
      tab.relativePath = relativePath;
      tab.kind = detectFileKind(result.filePath);
      tab.language = detectLanguage(result.filePath);
      tab.content = result.writtenContent;
      tab.diskContent = result.writtenContent;
      tab.previousDiskContent = null;
      tab.diskHash = result.diskHash;
      tab.encoding = result.encoding;
      tab.lineEnding = result.lineEnding;
      tab.dirty = false;
      tab.externallyModified = false;
      tab.isVirtual = false;
      tab.isExternal = isExternal;

      if (this.activeTabId === oldId) {
        this.activeTabId = tab.id;
      }

      return { ok: true, tab };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public convertTabEncoding(tabId: string, targetEncoding: EncodingId): ConvertEncodingResult {
    const tab = this.requireTab(tabId);
    const encoded = encodeText(tab.content, targetEncoding, {
      strict: false,
      lineEnding: tab.lineEnding,
    });
    tab.encoding = targetEncoding;
    return {
      tab,
      unmappable: encoded.unmappable,
      lossy: encoded.lossy,
    };
  }

  public async reloadWithEncoding(tabId: string, encoding: EncodingId): Promise<TabState> {
    if (!this.workspaceRoot) {
      throw new Error('Workspace root is not set');
    }
    const tab = this.requireTab(tabId);
    const loaded = await readWorkspaceFile(this.workspaceRoot, tab.filePath, encoding);

    tab.previousDiskContent = null;
    tab.diskContent = loaded.content;
    tab.content = loaded.content;
    tab.diskHash = loaded.diskHash;
    tab.encoding = loaded.encoding;
    tab.lineEnding = loaded.lineEnding;
    tab.dirty = false;
    tab.externallyModified = false;
    return tab;
  }

  public async reloadFromDisk(tabId: string): Promise<TabState> {
    if (!this.workspaceRoot) {
      throw new Error('Workspace root is not set');
    }
    const tab = this.requireTab(tabId);
    const loaded = await readWorkspaceFile(this.workspaceRoot, tab.filePath);

    tab.previousDiskContent = tab.diskContent;
    tab.diskContent = loaded.content;
    tab.content = loaded.content;
    tab.diskHash = loaded.diskHash;
    tab.encoding = loaded.encoding;
    tab.lineEnding = loaded.lineEnding;
    tab.dirty = false;
    tab.externallyModified = false;
    return tab;
  }

  public dismissExternalChange(tabId: string): TabState {
    const tab = this.requireTab(tabId);
    tab.externallyModified = false;
    tab.dirty = true;
    return tab;
  }

  public handleExternalFileChange(
    filePath: string,
    bytes: Uint8Array,
    diskHash: string,
  ): ExternalFileChangeEvent | null {
    const tab = this.findTabByPath(filePath);
    if (!tab) {
      return null;
    }
    if (tab.diskHash === diskHash) {
      return null;
    }

    const detected = detectEncoding(bytes);
    const decoded = decodeText(bytes, detected.encoding);

    if (!tab.dirty) {
      tab.previousDiskContent = tab.diskContent;
      tab.diskContent = decoded.text;
      tab.content = decoded.text;
      tab.diskHash = diskHash;
      tab.encoding = decoded.encoding;
      tab.lineEnding = decoded.lineEnding;
      tab.externallyModified = false;

      const event: ExternalFileChangeEvent = {
        tabId: tab.id,
        autoReloaded: true,
        content: tab.content,
        previousDiskContent: tab.previousDiskContent,
        diskContent: tab.diskContent,
        diskHash: tab.diskHash,
        encoding: tab.encoding,
      };
      this.onExternalFileChange?.(event);
      return event;
    }

    // Dirty buffer conflict: preserve user content and dirty=true
    tab.diskContent = decoded.text;
    tab.diskHash = diskHash;
    tab.externallyModified = true;

    const event: ExternalFileChangeEvent = {
      tabId: tab.id,
      autoReloaded: false,
      previousDiskContent: tab.previousDiskContent,
      diskContent: tab.diskContent,
      diskHash: tab.diskHash,
      encoding: decoded.encoding,
    };
    this.onExternalFileChange?.(event);
    return event;
  }

  public addAnnotation(
    input: NewAnnotationInput,
    source: 'ui' | 'mcp' = 'ui',
  ): Annotation {
    const annotation = createAnnotation(input);
    this.annotations.push(annotation);

    if (source === 'mcp') {
      this.onStateSyncedFromMcp?.({
        eventType: 'comment-added',
        activeTabId: this.activeTabId,
        annotations: this.annotations,
        mcpStatus: this.getMcpStatus(),
      });
    }
    return annotation;
  }

  public resolveAnnotation(id: string, resolved: boolean): Annotation[] {
    const item = this.annotations.find((a) => a.id === id);
    if (item) {
      item.status = resolved ? 'resolved' : 'open';
    }
    return this.annotations;
  }

  public deleteAnnotation(id: string): Annotation[] {
    this.annotations = this.annotations.filter((a) => a.id !== id);
    return this.annotations;
  }

  public async runAiAction(req: AiActionRequest): Promise<AiActionResult> {
    return executeAiAction(req, this.getSettings());
  }

  public dispose(): void {
    this.closeWatcher();
  }

  private closeWatcher(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }

  private isSameTab(tab: TabState, tabIdOrPath: string): boolean {
    if (tab.id === tabIdOrPath) {
      return true;
    }
    if (tab.isVirtual) {
      return false;
    }
    return normalizePathForCompare(tab.filePath) === normalizePathForCompare(tabIdOrPath);
  }

  public findTab(tabId: string): TabState | undefined {
    return this.tabs.find((t) => this.isSameTab(t, tabId));
  }

  public findTabByPath(canonicalPath: string): TabState | undefined {
    const key = normalizePathForCompare(canonicalPath);
    return this.tabs.find((t) => !t.isVirtual && normalizePathForCompare(t.filePath) === key);
  }

  private requireTab(tabId: string): TabState {
    const tab = this.findTab(tabId);
    if (!tab) {
      throw new Error(`Tab not found: ${tabId}`);
    }
    return tab;
  }

  private buildSelectionFromOptions(
    tab: TabState,
    options?: OpenFileOptions,
  ): SelectionState | null {
    if (!options) {
      return null;
    }

    if (options.csvRow !== undefined || options.csvCol !== undefined) {
      const row = options.csvRow ?? 0;
      const col = options.csvCol ?? 0;
      const table = parseCsv(tab.content);
      const columnName = table.headers[col] ?? `Column ${col}`;
      return {
        type: 'cell',
        csvRow: row,
        csvCol: col,
        csvColumnName: columnName,
      };
    }

    if (options.startLine !== undefined || options.endLine !== undefined) {
      const startLine = options.startLine ?? 1;
      const endLine = options.endLine ?? startLine;
      return {
        type: 'lines',
        startLine,
        endLine,
      };
    }

    return null;
  }
}
