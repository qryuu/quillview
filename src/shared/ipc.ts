import type {
  AiActionRequest,
  AiActionResult,
  Annotation,
  AppSettings,
  EncodingId,
  LineEnding,
  McpStatus,
  SelectionState,
  TabState,
  WorkspaceNode,
} from '../core/types';

export const IPC_CHANNELS = {
  OPEN_WORKSPACE_DIALOG: 'quillview:open-workspace-dialog',
  SET_WORKSPACE: 'quillview:set-workspace',
  GET_WORKSPACE_STATE: 'quillview:get-workspace-state',
  OPEN_FILE: 'quillview:open-file',
  CLOSE_TAB: 'quillview:close-tab',
  SET_ACTIVE_TAB: 'quillview:set-active-tab',
  UPDATE_TAB_CONTENT: 'quillview:update-tab-content',
  UPDATE_TAB_SELECTION: 'quillview:update-tab-selection',
  SAVE_FILE: 'quillview:save-file',
  SAVE_FILE_AS: 'quillview:save-file-as',
  CONVERT_TAB_ENCODING: 'quillview:convert-tab-encoding',
  RELOAD_WITH_ENCODING: 'quillview:reload-with-encoding',
  RELOAD_FROM_DISK: 'quillview:reload-from-disk',
  DISMISS_EXTERNAL_CHANGE: 'quillview:dismiss-external-change',
  ADD_ANNOTATION: 'quillview:add-annotation',
  RESOLVE_ANNOTATION: 'quillview:resolve-annotation',
  DELETE_ANNOTATION: 'quillview:delete-annotation',
  RUN_AI_ACTION: 'quillview:run-ai-action',
  GET_SETTINGS: 'quillview:get-settings',
  SAVE_SETTINGS: 'quillview:save-settings',
  EVENT_FILE_EXTERNAL_CHANGE: 'quillview:event-file-external-change',
  EVENT_WORKSPACE_TREE_CHANGED: 'quillview:event-workspace-tree-changed',
  EVENT_STATE_SYNCED_FROM_MCP: 'quillview:event-state-synced-from-mcp',
  EVENT_MENU_COMMAND: 'quillview:event-menu-command',
  EVENT_SETTINGS_CHANGED: 'quillview:event-settings-changed',
} as const;

export type MenuCommand =
  | 'open-folder'
  | 'save-active-tab'
  | 'close-active-tab'
  | 'open-settings'
  | 'toggle-sidebar'
  | 'toggle-inspector'
  | 'toggle-diff'
  | 'toggle-theme'
  | 'show-mcp-config';

export interface OpenFileOptions {
  startLine?: number;
  endLine?: number;
  csvRow?: number;
  csvCol?: number;
}

export interface SaveFileOptions {
  content?: string;
  encoding?: EncodingId;
  lineEnding?: LineEnding;
  forceLossy?: boolean;
}

export interface SaveFileResult {
  ok: boolean;
  tab?: TabState;
  unmappable?: string[];
  lossy?: boolean;
  error?: string;
}

export interface ConvertEncodingResult {
  tab: TabState;
  unmappable: string[];
  lossy: boolean;
}

export interface WorkspaceStateSnapshot {
  rootPath: string | null;
  tree: WorkspaceNode[];
  tabs: TabState[];
  activeTabId: string | null;
  annotations: Annotation[];
  mcpStatus: McpStatus;
  settings: AppSettings;
}

export interface ExternalFileChangeEvent {
  tabId: string;
  autoReloaded: boolean;
  content?: string;
  previousDiskContent: string | null;
  diskContent: string;
  diskHash: string;
  encoding: EncodingId;
}

export interface McpStateSyncEvent {
  eventType: 'tab-opened' | 'comment-added' | 'selection-updated' | 'edit-proposed';
  tab?: TabState;
  activeTabId: string | null;
  annotations: Annotation[];
  mcpStatus: McpStatus;
}

export type NewAnnotationInput = Omit<Annotation, 'id' | 'createdAt' | 'status'>;

export interface QuillViewApi {
  // Workspace & Files
  openWorkspaceDialog(): Promise<string | null>;
  setWorkspace(rootPath: string): Promise<{ rootPath: string; tree: WorkspaceNode[] }>;
  getWorkspaceState(): Promise<WorkspaceStateSnapshot>;
  openFile(filePath: string, options?: OpenFileOptions): Promise<TabState>;
  closeTab(tabId: string): Promise<void>;
  setActiveTab(tabId: string): Promise<void>;
  updateTabContent(tabId: string, content: string): Promise<void>;
  updateTabSelection(tabId: string, selection: SelectionState): Promise<void>;
  saveFile(tabId: string, options?: SaveFileOptions): Promise<SaveFileResult>;
  saveFileAs(tabId: string, options?: SaveFileOptions): Promise<SaveFileResult>;
  convertTabEncoding(tabId: string, targetEncoding: EncodingId): Promise<ConvertEncodingResult>;
  reloadWithEncoding(tabId: string, encoding: EncodingId): Promise<TabState>;
  reloadFromDisk(tabId: string): Promise<TabState>;
  dismissExternalChange(tabId: string): Promise<TabState>;

  // Annotations & AI & Settings
  addAnnotation(input: NewAnnotationInput): Promise<Annotation>;
  resolveAnnotation(id: string, resolved: boolean): Promise<Annotation[]>;
  deleteAnnotation(id: string): Promise<Annotation[]>;
  runAiAction(req: AiActionRequest): Promise<AiActionResult>;
  getSettings(): Promise<AppSettings>;
  saveSettings(partial: Partial<AppSettings>): Promise<AppSettings>;

  // Main -> Renderer Push Events
  onFileExternalChange(cb: (payload: ExternalFileChangeEvent) => void): () => void;
  onWorkspaceTreeChanged(cb: (tree: WorkspaceNode[]) => void): () => void;
  onStateSyncedFromMcp(cb: (payload: McpStateSyncEvent) => void): () => void;
  onMenuCommand(cb: (command: MenuCommand) => void): () => void;
  onSettingsChanged(cb: (settings: AppSettings) => void): () => void;
}

declare global {
  interface Window {
    quillView: QuillViewApi;
  }
}
