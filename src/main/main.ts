import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, session, shell } from 'electron';
import type {
  AiActionRequest,
  EncodingId,
  SelectionState,
} from '../core/types';
import { isValidLocaleSetting, resolveLocale, type LocaleSetting } from '../shared/i18n';
import {
  IPC_CHANNELS,
  type NewAnnotationInput,
  type OpenFileOptions,
  type SaveFileOptions,
} from '../shared/ipc';
import { AppStateManager } from './appState';
import { resolveSafeAllowedPath, resolveSafeWorkspacePath } from './fileService';
import { McpHttpServer } from './mcpServer';
import { buildApplicationMenu } from './menu';
import { SettingsManager } from './settings';

// Must be called synchronously at module top level before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'quillview-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

interface CliArgs {
  workspace?: string;
  mcpPort?: number;
  userDataDir?: string;
  locale?: LocaleSetting;
}

function parseCliArgs(argv: string[]): CliArgs {
  const rawArgs = argv.slice(app.isPackaged ? 1 : 2);
  const parsed: CliArgs = {};

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === '--workspace' && i + 1 < rawArgs.length) {
      parsed.workspace = rawArgs[++i];
    } else if (arg.startsWith('--workspace=')) {
      parsed.workspace = arg.slice('--workspace='.length);
    } else if (arg === '--mcp-port' && i + 1 < rawArgs.length) {
      const port = Number(rawArgs[++i]);
      if (Number.isInteger(port) && port >= 0 && port <= 65535) {
        parsed.mcpPort = port;
      }
    } else if (arg.startsWith('--mcp-port=')) {
      const port = Number(arg.slice('--mcp-port='.length));
      if (Number.isInteger(port) && port >= 0 && port <= 65535) {
        parsed.mcpPort = port;
      }
    } else if (arg === '--user-data-dir' && i + 1 < rawArgs.length) {
      parsed.userDataDir = rawArgs[++i];
    } else if (arg.startsWith('--user-data-dir=')) {
      parsed.userDataDir = arg.slice('--user-data-dir='.length);
    } else if (arg === '--locale' && i + 1 < rawArgs.length) {
      const loc = rawArgs[++i];
      if (isValidLocaleSetting(loc)) {
        parsed.locale = loc;
      }
    } else if (arg.startsWith('--locale=')) {
      const loc = arg.slice('--locale='.length);
      if (isValidLocaleSetting(loc)) {
        parsed.locale = loc;
      }
    }
  }

  return parsed;
}

const SAFE_ASSET_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const cliArgs = parseCliArgs(process.argv);
if (cliArgs.userDataDir) {
  app.setPath('userData', path.resolve(cliArgs.userDataDir));
}

let mainWindow: BrowserWindow | null = null;
let appState: AppStateManager | null = null;
let mcpServer: McpHttpServer | null = null;
let cleanupPromise: Promise<void> | null = null;

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function refreshApplicationMenu(state: AppStateManager): void {
  const settings = state.getSettings();
  const resolvedLocale = resolveLocale(settings.locale, app.getLocale());
  const menu = buildApplicationMenu(resolvedLocale, settings.locale, {
    onCommand: (command) => {
      sendToRenderer(IPC_CHANNELS.EVENT_MENU_COMMAND, command);
    },
    onSelectLocale: (localeSetting) => {
      void state.saveSettings({ locale: localeSetting }).then((updated) => {
        refreshApplicationMenu(state);
        sendToRenderer(IPC_CHANNELS.EVENT_SETTINGS_CHANGED, updated);
      });
    },
  });
  Menu.setApplicationMenu(menu);
}

function registerAssetProtocol(): void {
  protocol.handle('quillview-asset', async (request) => {
    try {
      const workspaceRoot = appState?.getWorkspaceRoot() ?? null;
      const allowedRoots = appState?.getSettings().mcpAllowedRoots ?? [];
      if (!workspaceRoot && allowedRoots.length === 0) {
        return new Response('Workspace not open', { status: 404 });
      }

      const parsedUrl = new URL(request.url);
      const rawPath = parsedUrl.pathname.startsWith('/')
        ? parsedUrl.pathname.slice(1)
        : parsedUrl.pathname;
      const decodedRelPath = decodeURIComponent(rawPath);

      if (!decodedRelPath) {
        return new Response('Missing asset path', { status: 400 });
      }

      let canonicalPath: string;
      const activeTab = appState?.getActiveTab();
      if (activeTab?.isExternal && !activeTab.isVirtual && !path.isAbsolute(decodedRelPath)) {
        const externalCandidate = path.resolve(path.dirname(activeTab.filePath), decodedRelPath);
        canonicalPath = resolveSafeAllowedPath(workspaceRoot, allowedRoots, externalCandidate)
          .canonicalPath;
      } else if (workspaceRoot) {
        canonicalPath = resolveSafeWorkspacePath(workspaceRoot, decodedRelPath);
      } else {
        canonicalPath = resolveSafeAllowedPath(null, allowedRoots, decodedRelPath).canonicalPath;
      }
      const ext = path.extname(canonicalPath).toLowerCase();
      const mimeType = SAFE_ASSET_MIME_TYPES[ext];
      if (!mimeType) {
        return new Response('Unsupported asset type', { status: 403 });
      }

      const data = await fs.promises.readFile(canonicalPath);
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Asset not found or forbidden', { status: 403 });
    }
  });
}

function registerCspHeaders(devUrl: string | undefined): void {
  const connectSrc = devUrl
    ? `'self' http://127.0.0.1:* ws://127.0.0.1:* ws://localhost:* https:`
    : `'self' http://127.0.0.1:* https:`;

  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: quillview-asset:",
    "font-src 'self' data:",
    `connect-src ${connectSrc}`,
  ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType === 'mainFrame') {
      const headers = { ...(details.responseHeaders ?? {}) };
      headers['Content-Security-Policy'] = [csp];
      callback({ responseHeaders: headers });
      return;
    }
    callback({ responseHeaders: details.responseHeaders });
  });
}

function registerIpcHandlers(state: AppStateManager): void {
  ipcMain.handle(IPC_CHANNELS.OPEN_WORKSPACE_DIALOG, async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    return res.filePaths[0];
  });

  ipcMain.handle(IPC_CHANNELS.SET_WORKSPACE, async (_event, rootPath: string) => {
    return state.setWorkspace(rootPath);
  });

  ipcMain.handle(IPC_CHANNELS.GET_WORKSPACE_STATE, () => {
    return state.getWorkspaceState();
  });

  ipcMain.handle(
    IPC_CHANNELS.OPEN_FILE,
    async (_event, filePath: string, options?: OpenFileOptions) => {
      return state.openFile(filePath, options, 'ui');
    },
  );

  ipcMain.handle(IPC_CHANNELS.CLOSE_TAB, (_event, tabId: string) => {
    state.closeTab(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.SET_ACTIVE_TAB, (_event, tabId: string) => {
    state.setActiveTab(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_TAB_CONTENT, (_event, tabId: string, content: string) => {
    state.updateTabContent(tabId, content);
  });

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_TAB_SELECTION,
    (_event, tabId: string, selection: SelectionState) => {
      state.updateTabSelection(tabId, selection);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SAVE_FILE,
    async (_event, tabId: string, options?: SaveFileOptions) => {
      return state.saveFile(tabId, options);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SAVE_FILE_AS,
    async (_event, tabId: string, options?: SaveFileOptions) => {
      const tab = state.findTab(tabId);
      if (!tab) {
        return { ok: false, error: `Tab not found: ${tabId}` };
      }
      const win = mainWindow ?? BrowserWindow.getFocusedWindow();
      const defaultDir = state.getWorkspaceRoot() ?? app.getPath('documents');
      const defaultPath = path.join(defaultDir, tab.fileName);
      const dialogOpts = { defaultPath };
      const res = win
        ? await dialog.showSaveDialog(win, dialogOpts)
        : await dialog.showSaveDialog(dialogOpts);
      if (res.canceled || !res.filePath) {
        return { ok: false, error: 'Canceled' };
      }
      return state.saveFileToPath(tabId, res.filePath, options);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.CONVERT_TAB_ENCODING,
    (_event, tabId: string, targetEncoding: EncodingId) => {
      return state.convertTabEncoding(tabId, targetEncoding);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.RELOAD_WITH_ENCODING,
    async (_event, tabId: string, encoding: EncodingId) => {
      return state.reloadWithEncoding(tabId, encoding);
    },
  );

  ipcMain.handle(IPC_CHANNELS.RELOAD_FROM_DISK, async (_event, tabId: string) => {
    return state.reloadFromDisk(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.DISMISS_EXTERNAL_CHANGE, (_event, tabId: string) => {
    return state.dismissExternalChange(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.ADD_ANNOTATION, (_event, input: NewAnnotationInput) => {
    return state.addAnnotation(input, 'ui');
  });

  ipcMain.handle(IPC_CHANNELS.RESOLVE_ANNOTATION, (_event, id: string, resolved: boolean) => {
    return state.resolveAnnotation(id, resolved);
  });

  ipcMain.handle(IPC_CHANNELS.DELETE_ANNOTATION, (_event, id: string) => {
    return state.deleteAnnotation(id);
  });

  ipcMain.handle(IPC_CHANNELS.RUN_AI_ACTION, async (_event, req: AiActionRequest) => {
    return state.runAiAction(req);
  });

  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, () => {
    return state.getSettings();
  });

  ipcMain.handle(IPC_CHANNELS.SAVE_SETTINGS, async (_event, partial) => {
    const updated = await state.saveSettings(partial);
    nativeTheme.themeSource = updated.theme;
    refreshApplicationMenu(state);
    void mcpServer?.syncDiscoveryFile();
    return updated;
  });
}

async function createMainWindow(): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'QuillView',
    backgroundColor: '#0f1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL || process.env.QUILLVIEW_DEV_URL;
  win.webContents.on('will-navigate', (event, url) => {
    const allowedOrigin = devUrl ? new URL(devUrl).origin : 'file://';
    if (!url.startsWith(allowedOrigin)) {
      event.preventDefault();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  if (devUrl) {
    await win.loadURL(devUrl);
  } else {
    await win.loadFile(path.join(__dirname, '../../renderer/index.html'));
  }

  return win;
}

async function shutdown(): Promise<void> {
  if (cleanupPromise) {
    return cleanupPromise;
  }
  cleanupPromise = (async () => {
    try {
      await mcpServer?.stop();
    } catch {
      // ignore
    }
    try {
      appState?.dispose();
    } catch {
      // ignore
    }
  })();
  return cleanupPromise;
}

async function bootstrap(): Promise<void> {
  await app.whenReady();

  const userDataDir = app.getPath('userData');
  const devUrl = process.env.ELECTRON_RENDERER_URL || process.env.QUILLVIEW_DEV_URL;

  registerAssetProtocol();
  registerCspHeaders(devUrl);

  const settingsManager = new SettingsManager({
    userDataDir,
    cliMcpPort: cliArgs.mcpPort,
    cliLocale: cliArgs.locale,
  });

  appState = new AppStateManager({
    settingsManager,
    onExternalFileChange: (event) => {
      sendToRenderer(IPC_CHANNELS.EVENT_FILE_EXTERNAL_CHANGE, event);
    },
    onWorkspaceTreeChanged: (tree) => {
      sendToRenderer(IPC_CHANNELS.EVENT_WORKSPACE_TREE_CHANGED, tree);
    },
    onStateSyncedFromMcp: (event) => {
      sendToRenderer(IPC_CHANNELS.EVENT_STATE_SYNCED_FROM_MCP, event);
    },
  });

  const initialWorkspace = cliArgs.workspace || process.env.QUILLVIEW_WORKSPACE;
  if (initialWorkspace) {
    try {
      await appState.setWorkspace(initialWorkspace);
    } catch {
      // Ignore invalid initial workspace; user can open another folder from UI
    }
  }

  const effectiveSettings = settingsManager.getSettings();
  nativeTheme.themeSource = effectiveSettings.theme;
  mcpServer = new McpHttpServer({
    appState,
    preferredPort: effectiveSettings.mcpPort,
    userDataDir,
  });
  await mcpServer.start();

  registerIpcHandlers(appState);
  refreshApplicationMenu(appState);
  mainWindow = await createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow().then((win) => {
        mainWindow = win;
      });
    }
  });
}

let isQuitting = false;

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (isQuitting) {
    return;
  }
  event.preventDefault();
  isQuitting = true;
  void shutdown().finally(() => {
    app.quit();
  });
});

void bootstrap().catch((err) => {
  process.stderr.write(`QuillView startup error: ${err instanceof Error ? err.stack : String(err)}\n`);
  void shutdown().finally(() => app.exit(1));
});
