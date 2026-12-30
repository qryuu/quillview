import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type {
  AiActionRequest,
  AppSettings,
  EncodingId,
  SelectionState,
  WorkspaceNode,
} from '../core/types';
import type {
  QuillViewApi,
  ExternalFileChangeEvent,
  IPC_CHANNELS as SharedIpcChannels,
  McpStateSyncEvent,
  MenuCommand,
  NewAnnotationInput,
  OpenFileOptions,
  SaveFileOptions,
} from '../shared/ipc';

// Keep channel map strictly typed against src/shared/ipc.ts without emitting runtime relative require()
// so Electron sandbox: true preload works cleanly when compiled directly by tsc.
const CHANNELS: typeof SharedIpcChannels = {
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

const api: QuillViewApi = {
  openWorkspaceDialog: () => ipcRenderer.invoke(CHANNELS.OPEN_WORKSPACE_DIALOG),
  setWorkspace: (rootPath: string) => ipcRenderer.invoke(CHANNELS.SET_WORKSPACE, rootPath),
  getWorkspaceState: () => ipcRenderer.invoke(CHANNELS.GET_WORKSPACE_STATE),
  openFile: (filePath: string, options?: OpenFileOptions) =>
    ipcRenderer.invoke(CHANNELS.OPEN_FILE, filePath, options),
  closeTab: (tabId: string) => ipcRenderer.invoke(CHANNELS.CLOSE_TAB, tabId),
  setActiveTab: (tabId: string) => ipcRenderer.invoke(CHANNELS.SET_ACTIVE_TAB, tabId),
  updateTabContent: (tabId: string, content: string) =>
    ipcRenderer.invoke(CHANNELS.UPDATE_TAB_CONTENT, tabId, content),
  updateTabSelection: (tabId: string, selection: SelectionState) =>
    ipcRenderer.invoke(CHANNELS.UPDATE_TAB_SELECTION, tabId, selection),
  saveFile: (tabId: string, options?: SaveFileOptions) =>
    ipcRenderer.invoke(CHANNELS.SAVE_FILE, tabId, options),
  saveFileAs: (tabId: string, options?: SaveFileOptions) =>
    ipcRenderer.invoke(CHANNELS.SAVE_FILE_AS, tabId, options),
  convertTabEncoding: (tabId: string, targetEncoding: EncodingId) =>
    ipcRenderer.invoke(CHANNELS.CONVERT_TAB_ENCODING, tabId, targetEncoding),
  reloadWithEncoding: (tabId: string, encoding: EncodingId) =>
    ipcRenderer.invoke(CHANNELS.RELOAD_WITH_ENCODING, tabId, encoding),
  reloadFromDisk: (tabId: string) => ipcRenderer.invoke(CHANNELS.RELOAD_FROM_DISK, tabId),
  dismissExternalChange: (tabId: string) =>
    ipcRenderer.invoke(CHANNELS.DISMISS_EXTERNAL_CHANGE, tabId),

  addAnnotation: (input: NewAnnotationInput) =>
    ipcRenderer.invoke(CHANNELS.ADD_ANNOTATION, input),
  resolveAnnotation: (id: string, resolved: boolean) =>
    ipcRenderer.invoke(CHANNELS.RESOLVE_ANNOTATION, id, resolved),
  deleteAnnotation: (id: string) => ipcRenderer.invoke(CHANNELS.DELETE_ANNOTATION, id),
  runAiAction: (req: AiActionRequest) => ipcRenderer.invoke(CHANNELS.RUN_AI_ACTION, req),
  getSettings: () => ipcRenderer.invoke(CHANNELS.GET_SETTINGS),
  saveSettings: (partial) => ipcRenderer.invoke(CHANNELS.SAVE_SETTINGS, partial),

  onFileExternalChange: (cb: (payload: ExternalFileChangeEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: ExternalFileChangeEvent) => cb(payload);
    ipcRenderer.on(CHANNELS.EVENT_FILE_EXTERNAL_CHANGE, listener);
    return () => ipcRenderer.removeListener(CHANNELS.EVENT_FILE_EXTERNAL_CHANGE, listener);
  },

  onWorkspaceTreeChanged: (cb: (tree: WorkspaceNode[]) => void) => {
    const listener = (_event: IpcRendererEvent, tree: WorkspaceNode[]) => cb(tree);
    ipcRenderer.on(CHANNELS.EVENT_WORKSPACE_TREE_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.EVENT_WORKSPACE_TREE_CHANGED, listener);
  },

  onStateSyncedFromMcp: (cb: (payload: McpStateSyncEvent) => void) => {
    const listener = (_event: IpcRendererEvent, payload: McpStateSyncEvent) => cb(payload);
    ipcRenderer.on(CHANNELS.EVENT_STATE_SYNCED_FROM_MCP, listener);
    return () => ipcRenderer.removeListener(CHANNELS.EVENT_STATE_SYNCED_FROM_MCP, listener);
  },

  onMenuCommand: (cb: (command: MenuCommand) => void) => {
    const listener = (_event: IpcRendererEvent, command: MenuCommand) => cb(command);
    ipcRenderer.on(CHANNELS.EVENT_MENU_COMMAND, listener);
    return () => ipcRenderer.removeListener(CHANNELS.EVENT_MENU_COMMAND, listener);
  },

  onSettingsChanged: (cb: (settings: AppSettings) => void) => {
    const listener = (_event: IpcRendererEvent, settings: AppSettings) => cb(settings);
    ipcRenderer.on(CHANNELS.EVENT_SETTINGS_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.EVENT_SETTINGS_CHANGED, listener);
  },
};

contextBridge.exposeInMainWorld('quillView', api);
