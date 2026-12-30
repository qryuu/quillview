import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiActionKind,
  AiActionResult,
  Annotation,
  AppSettings,
  EncodingId,
  LineEnding,
  McpStatus,
  ResolvedTheme,
  SelectionState,
  TabState,
  ThemeSetting,
  WorkspaceNode,
} from '../../core/types';
import type { NewAnnotationInput, OpenFileOptions } from '../../shared/ipc';
import {
  resolveLocale,
  SUPPORTED_LOCALES,
  translate,
  type LocaleId,
  type LocaleSetting,
} from '../../shared/i18n';

export type MarkdownViewMode = 'view' | 'split' | 'edit';
export type CodeViewMode = 'highlight' | 'edit';
export type InspectorTabId = 'review' | 'diff' | 'ai' | 'mcp';

export interface LossyPromptState {
  tabId: string;
  targetEncoding: EncodingId;
  unmappable: string[];
  previousEncoding: EncodingId;
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  locale: 'auto',
  aiProvider: 'mock',
  aiModel: 'mock-companion',
  aiBaseUrl: '',
  aiApiKey: '',
  mcpPort: 39420,
  mcpAuthToken: '',
  mcpPublicUrl: '',
  mcpAllowedRoots: [],
};

const DEFAULT_MCP_STATUS: McpStatus = {
  running: false,
  host: '127.0.0.1',
  port: 39420,
  endpointUrl: 'http://127.0.0.1:39420/mcp',
  recentCalls: [],
};

export function useAppStore() {
  const [loading, setLoading] = useState(true);
  const [rootPath, setRootPath] = useState<string | null>(null);
  const [tree, setTree] = useState<WorkspaceNode[]>([]);
  const [tabs, setTabs] = useState<TabState[]>([]);
  const [activeTabId, setActiveTabIdState] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [mcpStatus, setMcpStatus] = useState<McpStatus>(DEFAULT_MCP_STATUS);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('review');
  const [markdownMode, setMarkdownMode] = useState<MarkdownViewMode>('view');
  const [codeMode, setCodeMode] = useState<CodeViewMode>('highlight');
  const [diffTabs, setDiffTabs] = useState<Record<string, boolean>>({});
  const [autoReloadTabs, setAutoReloadTabs] = useState<Record<string, boolean>>({});
  const [lossyPrompt, setLossyPrompt] = useState<LossyPromptState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiActionResult | null>(null);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return true;
  });

  const tabsRef = useRef<TabState[]>(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef<string | null>(activeTabId);
  activeTabIdRef.current = activeTabId;

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId]
  );

  const resolvedLocale = useMemo<LocaleId>(() => {
    const browserLocale =
      typeof navigator !== 'undefined' ? navigator.language : undefined;
    return resolveLocale(settings.locale, browserLocale);
  }, [settings.locale]);
  const resolvedLocaleRef = useRef<LocaleId>(resolvedLocale);
  resolvedLocaleRef.current = resolvedLocale;

  const resolvedTheme: ResolvedTheme =
    settings.theme === 'system'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : settings.theme;

  // Track OS color scheme changes for 'system' theme
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Apply resolved theme attribute on <html>
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  // Initial load + Main -> Renderer IPC event subscriptions
  useEffect(() => {
    let disposed = false;

    async function init() {
      try {
        const snapshot = await window.quillView.getWorkspaceState();
        if (disposed) return;
        setRootPath(snapshot.rootPath);
        setTree(snapshot.tree);
        setTabs(snapshot.tabs);
        setActiveTabIdState(snapshot.activeTabId);
        setAnnotations(snapshot.annotations);
        setMcpStatus(snapshot.mcpStatus);
        setSettings(snapshot.settings);
      } catch (err) {
        if (!disposed) {
          setStatusMessage(
            err instanceof Error
              ? err.message
              : translate(resolvedLocaleRef.current, 'status.initFailed')
          );
        }
      } finally {
        if (!disposed) {
          setLoading(false);
        }
      }
    }

    void init();

    const unsubTree = window.quillView.onWorkspaceTreeChanged((nextTree) => {
      setTree(nextTree);
    });

    const unsubExt = window.quillView.onFileExternalChange((payload) => {
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== payload.tabId) return tab;
          if (payload.autoReloaded) {
            return {
              ...tab,
              content: payload.content ?? payload.diskContent,
              diskContent: payload.diskContent,
              previousDiskContent: payload.previousDiskContent,
              diskHash: payload.diskHash,
              encoding: payload.encoding,
              dirty: false,
              externallyModified: false,
            };
          }
          // Conflict: keep user's unsaved buffer intact
          return {
            ...tab,
            diskContent: payload.diskContent,
            previousDiskContent: payload.previousDiskContent,
            diskHash: payload.diskHash,
            externallyModified: true,
          };
        })
      );
      if (payload.autoReloaded) {
        setAutoReloadTabs((prev) => ({ ...prev, [payload.tabId]: true }));
      }
    });

    const unsubMcp = window.quillView.onStateSyncedFromMcp((payload) => {
      setAnnotations(payload.annotations);
      setMcpStatus(payload.mcpStatus);
      if (payload.activeTabId !== undefined) {
        setActiveTabIdState(payload.activeTabId);
      }
      if (payload.tab) {
        const incoming = payload.tab;
        setTabs((prev) => {
          const idx = prev.findIndex((t) => t.id === incoming.id);
          if (idx === -1) {
            return [...prev, incoming];
          }
          const existing = prev[idx];
          const next = [...prev];
          if (payload.eventType === 'edit-proposed' || incoming.isVirtual) {
            next[idx] = incoming;
          } else if (existing.dirty) {
            // State Sync Guard: if local tab has dirty === true, NEVER overwrite content or dirty on focus/open!
            next[idx] = {
              ...existing,
              selection: incoming.selection,
            };
          } else {
            next[idx] = {
              ...incoming,
              selection: incoming.selection,
            };
          }
          return next;
        });
        if (payload.eventType === 'edit-proposed') {
          setStatusMessage(
            translate(resolvedLocaleRef.current, 'status.mcpEditProposed', {
              fileName: incoming.fileName,
            })
          );
        }
      }
    });

    const unsubSettings = window.quillView.onSettingsChanged((nextSettings) => {
      setSettings(nextSettings);
    });

    return () => {
      disposed = true;
      unsubTree();
      unsubExt();
      unsubMcp();
      unsubSettings();
    };
  }, []);

  const openWorkspaceDialog = useCallback(async () => {
    const selected = await window.quillView.openWorkspaceDialog();
    if (!selected) return;
    const res = await window.quillView.setWorkspace(selected);
    setRootPath(res.rootPath);
    setTree(res.tree);
    setTabs([]);
    setActiveTabIdState(null);
  }, []);

  const openFile = useCallback(async (filePath: string, options?: OpenFileOptions) => {
    const tab = await window.quillView.openFile(filePath, options);
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === tab.id);
      if (idx === -1) return [...prev, tab];
      const existing = prev[idx];
      const next = [...prev];
      if (existing.dirty) {
        next[idx] = { ...existing, selection: tab.selection };
      } else {
        next[idx] = tab;
      }
      return next;
    });
    setActiveTabIdState(tab.id);
    setAiResult(null);
  }, []);

  const closeTab = useCallback(async (tabId: string) => {
    await window.quillView.closeTab(tabId);
    const currentTabs = tabsRef.current;
    const idx = currentTabs.findIndex((t) => t.id === tabId);
    const nextTabs = currentTabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabIdRef.current === tabId) {
      const nextActive =
        nextTabs.length === 0
          ? null
          : nextTabs[Math.min(Math.max(0, idx), nextTabs.length - 1)].id;
      setActiveTabIdState(nextActive);
    }
  }, []);

  const setActiveTab = useCallback(async (tabId: string) => {
    setActiveTabIdState(tabId);
    setAiResult(null);
    await window.quillView.setActiveTab(tabId);
  }, []);

  const updateTabContent = useCallback((tabId: string, content: string) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId) return tab;
        const dirty = content !== tab.diskContent;
        return { ...tab, content, dirty };
      })
    );
    void window.quillView.updateTabContent(tabId, content);
  }, []);

  const updateTabSelection = useCallback((tabId: string, selection: SelectionState) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === tabId ? { ...tab, selection } : tab))
    );
    void window.quillView.updateTabSelection(tabId, selection);
  }, []);

  const saveTab = useCallback(
    async (
      tabId: string,
      options?: { encoding?: EncodingId; lineEnding?: LineEnding; forceLossy?: boolean }
    ) => {
      const targetTab = tabsRef.current.find((t) => t.id === tabId);
      if (!targetTab) return;
      const targetEncoding = options?.encoding ?? targetTab.encoding;
      const savePayload = {
        content: targetTab.content,
        encoding: targetEncoding,
        lineEnding: options?.lineEnding ?? targetTab.lineEnding,
        forceLossy: options?.forceLossy,
      };
      const res = targetTab.isVirtual
        ? await window.quillView.saveFileAs(tabId, savePayload)
        : await window.quillView.saveFile(tabId, savePayload);

      if (!res.ok && res.lossy && res.unmappable && res.unmappable.length > 0) {
        setLossyPrompt({
          tabId,
          targetEncoding,
          unmappable: res.unmappable,
          previousEncoding: targetTab.encoding,
        });
        return;
      }

      if (!res.ok) {
        if (res.error !== 'Canceled') {
          setStatusMessage(
            res.error ?? translate(resolvedLocaleRef.current, 'status.saveFailed')
          );
        }
        return;
      }

      if (res.tab) {
        setTabs((prev) => prev.map((t) => (t.id === tabId ? res.tab! : t)));
        if (activeTabIdRef.current === tabId && res.tab.id !== tabId) {
          setActiveTabIdState(res.tab.id);
        }
        setAutoReloadTabs((prev) => ({ ...prev, [tabId]: false, [res.tab!.id]: false }));
        setLossyPrompt(null);
        setStatusMessage(
          translate(resolvedLocaleRef.current, 'status.savedFile', {
            fileName: res.tab.fileName,
          })
        );
      }
    },
    []
  );

  const changeEncoding = useCallback(async (tabId: string, targetEncoding: EncodingId) => {
    const targetTab = tabsRef.current.find((t) => t.id === tabId);
    if (!targetTab) return;
    const previousEncoding = targetTab.encoding;
    const res = await window.quillView.convertTabEncoding(tabId, targetEncoding);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? res.tab : t)));

    if (res.lossy && res.unmappable.length > 0) {
      setLossyPrompt({
        tabId,
        targetEncoding,
        unmappable: res.unmappable,
        previousEncoding,
      });
    }
  }, []);

  const confirmLossySave = useCallback(async () => {
    if (!lossyPrompt) return;
    const { tabId, targetEncoding } = lossyPrompt;
    setLossyPrompt(null);
    await saveTab(tabId, { encoding: targetEncoding, forceLossy: true });
  }, [lossyPrompt, saveTab]);

  const cancelLossySave = useCallback(async () => {
    if (!lossyPrompt) return;
    const { tabId, previousEncoding } = lossyPrompt;
    setLossyPrompt(null);
    // Restore previous encoding selection if it changed during convertTabEncoding
    const res = await window.quillView.convertTabEncoding(tabId, previousEncoding);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? res.tab : t)));
  }, [lossyPrompt]);

  const reloadWithEncoding = useCallback(async (tabId: string, encoding: EncodingId) => {
    const tab = await window.quillView.reloadWithEncoding(tabId, encoding);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? tab : t)));
    setAutoReloadTabs((prev) => ({ ...prev, [tabId]: false }));
    setStatusMessage(
      translate(resolvedLocaleRef.current, 'status.rereadFile', {
        fileName: tab.fileName,
        encoding,
      })
    );
  }, []);

  const reloadFromDisk = useCallback(async (tabId: string) => {
    const tab = await window.quillView.reloadFromDisk(tabId);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? tab : t)));
    setAutoReloadTabs((prev) => ({ ...prev, [tabId]: true }));
  }, []);

  const dismissExternalChange = useCallback(async (tabId: string) => {
    const tab = await window.quillView.dismissExternalChange(tabId);
    setTabs((prev) => prev.map((t) => (t.id === tabId ? tab : t)));
  }, []);

  const dismissAutoReloadNotice = useCallback((tabId: string) => {
    setAutoReloadTabs((prev) => ({ ...prev, [tabId]: false }));
  }, []);

  const toggleDiff = useCallback((tabId: string, open?: boolean) => {
    setDiffTabs((prev) => ({
      ...prev,
      [tabId]: open !== undefined ? open : !prev[tabId],
    }));
  }, []);

  const addAnnotation = useCallback(async (input: NewAnnotationInput) => {
    const created = await window.quillView.addAnnotation(input);
    setAnnotations((prev) => [...prev, created]);
    return created;
  }, []);

  const resolveAnnotation = useCallback(async (id: string, resolved: boolean) => {
    const next = await window.quillView.resolveAnnotation(id, resolved);
    setAnnotations(next);
  }, []);

  const deleteAnnotation = useCallback(async (id: string) => {
    const next = await window.quillView.deleteAnnotation(id);
    setAnnotations(next);
  }, []);

  const runAiAction = useCallback(
    async (action: AiActionKind, customPrompt?: string) => {
      if (!activeTab) return;
      setAiLoading(true);
      try {
        const result = await window.quillView.runAiAction({
          action,
          customPrompt,
          tab: {
            filePath: activeTab.filePath,
            relativePath: activeTab.relativePath,
            kind: activeTab.kind,
            language: activeTab.language,
            content: activeTab.content,
            selection: activeTab.selection,
          },
          annotations: annotations.filter(
            (a) => a.filePath === activeTab.filePath && a.status === 'open'
          ),
        });
        setAiResult(result);
      } catch (err) {
        setAiResult({
          ok: false,
          provider: settings.aiProvider,
          summary: '',
          error: err instanceof Error ? err.message : 'AI action failed',
        });
      } finally {
        setAiLoading(false);
      }
    },
    [activeTab, annotations, settings.aiProvider]
  );

  const applyAiProposal = useCallback(() => {
    if (!activeTab || !aiResult?.proposedContent) return;
    updateTabContent(activeTab.id, aiResult.proposedContent);
    setStatusMessage(
      translate(resolvedLocaleRef.current, 'status.appliedAi', {
        fileName: activeTab.fileName,
      })
    );
  }, [activeTab, aiResult, updateTabContent]);

  const saveSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const updated = await window.quillView.saveSettings(partial);
    setSettings(updated);
    const nextLocale = resolveLocale(
      updated.locale,
      typeof navigator !== 'undefined' ? navigator.language : undefined
    );
    setStatusMessage(translate(nextLocale, 'status.settingsSaved'));
    return updated;
  }, []);

  const toggleTheme = useCallback(async () => {
    const order: readonly ThemeSetting[] = ['system', 'light', 'dark'];
    const idx = order.indexOf(settings.theme);
    const nextTheme = order[(idx + 1) % order.length];
    await saveSettings({ theme: nextTheme });
  }, [settings.theme, saveSettings]);

  const cycleLocale = useCallback(async () => {
    const ids = SUPPORTED_LOCALES.map((l) => l.id);
    const currentIdx = ids.indexOf(resolvedLocale);
    const nextLocale: LocaleSetting = ids[(currentIdx + 1) % ids.length];
    await saveSettings({ locale: nextLocale });
  }, [resolvedLocale, saveSettings]);

  // Subscribe to native application menu commands
  useEffect(() => {
    const unsubMenu = window.quillView.onMenuCommand((command) => {
      switch (command) {
        case 'open-folder':
          void openWorkspaceDialog();
          break;
        case 'save-active-tab':
          if (activeTabIdRef.current) {
            void saveTab(activeTabIdRef.current);
          }
          break;
        case 'close-active-tab':
          if (activeTabIdRef.current) {
            void closeTab(activeTabIdRef.current);
          }
          break;
        case 'open-settings':
          setSettingsOpen(true);
          break;
        case 'toggle-sidebar':
          setLeftOpen((prev) => !prev);
          break;
        case 'toggle-inspector':
          setRightOpen((prev) => !prev);
          break;
        case 'toggle-diff':
          if (activeTabIdRef.current) {
            toggleDiff(activeTabIdRef.current);
          }
          break;
        case 'toggle-theme':
          void toggleTheme();
          break;
        case 'show-mcp-config':
          setRightOpen(true);
          setInspectorTab('mcp');
          break;
      }
    });
    return () => unsubMenu();
  }, [openWorkspaceDialog, saveTab, closeTab, toggleDiff, toggleTheme]);

  // Global Ctrl/Cmd+S shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (activeTabId) {
          e.preventDefault();
          void saveTab(activeTabId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTabId, saveTab]);

  return {
    loading,
    rootPath,
    tree,
    tabs,
    activeTab,
    activeTabId,
    annotations,
    mcpStatus,
    settings,
    resolvedTheme,
    leftOpen,
    setLeftOpen,
    rightOpen,
    setRightOpen,
    inspectorTab,
    setInspectorTab,
    markdownMode,
    setMarkdownMode,
    codeMode,
    setCodeMode,
    showDiff: activeTabId ? Boolean(diffTabs[activeTabId]) : false,
    showAutoReloadNotice: activeTabId ? Boolean(autoReloadTabs[activeTabId]) : false,
    lossyPrompt,
    settingsOpen,
    setSettingsOpen,
    statusMessage,
    setStatusMessage,
    aiLoading,
    aiResult,
    openWorkspaceDialog,
    openFile,
    closeTab,
    setActiveTab,
    updateTabContent,
    updateTabSelection,
    saveTab,
    changeEncoding,
    confirmLossySave,
    cancelLossySave,
    reloadWithEncoding,
    reloadFromDisk,
    dismissExternalChange,
    dismissAutoReloadNotice,
    toggleDiff,
    addAnnotation,
    resolveAnnotation,
    deleteAnnotation,
    runAiAction,
    applyAiProposal,
    saveSettings,
    toggleTheme,
    cycleLocale,
  };
}
