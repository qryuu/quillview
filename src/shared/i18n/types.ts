export type LocaleId = 'en' | 'ja';

export type LocaleSetting = 'auto' | LocaleId;

export interface LocaleOption {
  id: LocaleId;
  nativeLabel: string;
}

export const SUPPORTED_LOCALES: readonly LocaleOption[] = [
  { id: 'ja', nativeLabel: '日本語' },
  { id: 'en', nativeLabel: 'English' },
] as const;

export interface TranslationCatalog {
  // App & Empty State
  'app.loadingWorkspace': string;
  'app.emptyTitle': string;
  'app.emptyDescription': string;
  'app.openFolder': string;

  // Sidebar Explorer
  'sidebar.ariaLabel': string;
  'sidebar.title': string;
  'sidebar.openFolder': string;
  'sidebar.expand': string;
  'sidebar.collapse': string;
  'sidebar.noWorkspace': string;
  'sidebar.noFolderOpen': string;
  'sidebar.filterPlaceholder': string;
  'sidebar.filterAriaLabel': string;
  'sidebar.noMatchingFiles': string;
  'sidebar.openFolderHint': string;

  // Tab Bar
  'tabbar.ariaLabel': string;
  'tabbar.unsavedChanges': string;
  'tabbar.modifiedExternally': string;
  'tabbar.closeFile': string;
  'tabbar.previewBadge': string;
  'tabbar.externalBadge': string;

  // Action Toolbar
  'toolbar.mdModeAria': string;
  'toolbar.mdView': string;
  'toolbar.mdSplit': string;
  'toolbar.mdEdit': string;
  'toolbar.codeModeAria': string;
  'toolbar.codeHighlight': string;
  'toolbar.codeEdit': string;
  'toolbar.csvGrid': string;
  'toolbar.save': string;
  'toolbar.saveAs': string;
  'toolbar.saveTitle': string;
  'toolbar.encodingLabel': string;
  'toolbar.rereadSelectAria': string;
  'toolbar.reread': string;
  'toolbar.rereadTitle': string;
  'toolbar.diff': string;

  // External Change Banners
  'banner.conflictMessage': string;
  'banner.viewDiff': string;
  'banner.reload': string;
  'banner.keepBuffer': string;
  'banner.autoReloaded': string;
  'banner.autoReloadedWithDiff': string;
  'banner.dismiss': string;

  // Lossy Encoding Dialog
  'lossy.title': string;
  'lossy.descriptionPrefix': string;
  'lossy.descriptionSuffix': string;
  'lossy.cancel': string;
  'lossy.confirm': string;

  // Markdown & Code Editors
  'markdown.editorAria': string;
  'markdown.mermaidError': string;
  'code.editorAria': string;

  // CSV Grid
  'csv.globalFilterPlaceholder': string;
  'csv.globalFilterAria': string;
  'csv.searchPlaceholder': string;
  'csv.searchAria': string;
  'csv.searchPrevAria': string;
  'csv.searchNextAria': string;
  'csv.rowCount': string;
  'csv.sortableDesc': string;
  'csv.columnFallback': string;
  'csv.colFilterPlaceholder': string;
  'csv.colFilterAria': string;

  // Diff Overlay
  'diff.previousDisk': string;
  'diff.currentDiskAutoReloaded': string;
  'diff.diskExternal': string;
  'diff.unsavedBuffer': string;
  'diff.disk': string;
  'diff.currentBuffer': string;
  'diff.hunkSingular': string;
  'diff.hunkPlural': string;
  'diff.viewModeAria': string;
  'diff.unified': string;
  'diff.split': string;
  'diff.close': string;
  'diff.noDifferences': string;

  // Inspector Panel
  'inspector.ariaLabel': string;
  'inspector.title': string;
  'inspector.expand': string;
  'inspector.collapse': string;
  'inspector.tabReview': string;
  'inspector.tabDiff': string;
  'inspector.tabAi': string;
  'inspector.tabMcp': string;

  'inspector.addAnnotation': string;
  'inspector.severityAria': string;
  'inspector.severityFix': string;
  'inspector.severityQuestion': string;
  'inspector.severityRefactor': string;
  'inspector.severityNote': string;
  'inspector.annotationPlaceholder': string;
  'inspector.annotationDisabledPlaceholder': string;
  'inspector.annotationsCount': string;
  'inspector.filterAll': string;
  'inspector.filterOpen': string;
  'inspector.filterResolved': string;
  'inspector.noAnnotations': string;
  'inspector.resolve': string;
  'inspector.reopen': string;
  'inspector.deleteAnnotationAria': string;
  'inspector.structuredPrompt': string;
  'inspector.copyPrompt': string;
  'inspector.copiedPrompt': string;

  'inspector.diffSummary': string;
  'inspector.diffEmptyHint': string;
  'inspector.diffAdded': string;
  'inspector.diffRemoved': string;
  'inspector.diffChangedHunks': string;
  'inspector.openDiffView': string;

  'inspector.aiTitle': string;
  'inspector.aiKindAria': string;
  'inspector.aiExplain': string;
  'inspector.aiReview': string;
  'inspector.aiImprove': string;
  'inspector.aiFixAnnotations': string;
  'inspector.aiCustom': string;
  'inspector.aiCustomPlaceholder': string;
  'inspector.aiOptionalPlaceholder': string;
  'inspector.aiRun': string;
  'inspector.aiRunning': string;
  'inspector.aiFailed': string;
  'inspector.aiProviderLabel': string;
  'inspector.aiNoLineChanges': string;
  'inspector.aiApply': string;

  'inspector.mcpTitle': string;
  'inspector.mcpRunning': string;
  'inspector.mcpStopped': string;
  'inspector.mcpCopyConfig': string;
  'inspector.mcpCopiedConfig': string;
  'inspector.mcpRemoteTitle': string;
  'inspector.mcpAuthProtected': string;
  'inspector.mcpAuthLocalOnly': string;
  'inspector.mcpRemoteHint': string;
  'inspector.mcpTunnelCommandLabel': string;
  'inspector.mcpCopyTunnel': string;
  'inspector.mcpCopiedTunnel': string;
  'inspector.mcpCopyRemoteConfig': string;
  'inspector.mcpCopiedRemoteConfig': string;
  'inspector.mcpCopyVaultToken': string;
  'inspector.mcpCopiedVaultToken': string;
  'inspector.mcpRemotePromptTemplate': string;
  'inspector.mcpConfigureToken': string;
  'inspector.mcpRecentCalls': string;
  'inspector.mcpNoCalls': string;

  // Status Bar & Selection Formatting
  'status.noWorkspace': string;
  'status.noFile': string;
  'status.ready': string;
  'status.selectionCell': string;
  'status.selectionParagraph': string;
  'status.selectionLine': string;
  'status.selectionLines': string;
  'status.themeSystem': string;
  'status.themeLight': string;
  'status.themeDark': string;
  'status.themeSwitchTitle': string;
  'status.themeToggleAria': string;
  'status.languageToggleTitle': string;
  'status.languageToggleAria': string;
  'status.settings': string;
  'status.openSettingsAria': string;
  'status.savedFile': string;
  'status.saveFailed': string;
  'status.rereadFile': string;
  'status.appliedAi': string;
  'status.settingsSaved': string;
  'status.initFailed': string;
  'status.mcpEditProposed': string;

  // Settings Modal
  'settings.title': string;
  'settings.closeAria': string;
  'settings.languageLabel': string;
  'settings.languageAuto': string;
  'settings.themeLabel': string;
  'settings.themeSystem': string;
  'settings.themeDark': string;
  'settings.themeLight': string;
  'settings.providerLabel': string;
  'settings.providerMock': string;
  'settings.providerGemini': string;
  'settings.providerOpenAi': string;
  'settings.modelLabel': string;
  'settings.modelPlaceholder': string;
  'settings.baseUrlLabel': string;
  'settings.baseUrlPlaceholder': string;
  'settings.apiKeyLabel': string;
  'settings.apiKeyPlaceholder': string;
  'settings.mcpPortLabel': string;
  'settings.mcpAuthTokenLabel': string;
  'settings.mcpAuthTokenPlaceholder': string;
  'settings.mcpGenerateToken': string;
  'settings.showTokenAria': string;
  'settings.hideTokenAria': string;
  'settings.copyToken': string;
  'settings.copiedToken': string;
  'settings.mcpPublicUrlLabel': string;
  'settings.mcpPublicUrlPlaceholder': string;
  'settings.mcpAllowedRootsLabel': string;
  'settings.mcpAllowedRootsPlaceholder': string;
  'settings.cancel': string;
  'settings.save': string;

  // Native Electron Application Menu
  'menu.file': string;
  'menu.openFolder': string;
  'menu.save': string;
  'menu.closeTab': string;
  'menu.settings': string;
  'menu.quit': string;
  'menu.edit': string;
  'menu.undo': string;
  'menu.redo': string;
  'menu.cut': string;
  'menu.copy': string;
  'menu.paste': string;
  'menu.selectAll': string;
  'menu.view': string;
  'menu.toggleSidebar': string;
  'menu.toggleInspector': string;
  'menu.toggleDiff': string;
  'menu.toggleTheme': string;
  'menu.zoomIn': string;
  'menu.zoomOut': string;
  'menu.resetZoom': string;
  'menu.toggleDevTools': string;
  'menu.language': string;
  'menu.languageAuto': string;
  'menu.window': string;
  'menu.minimize': string;
  'menu.closeWindow': string;
  'menu.help': string;
  'menu.showMcpConfig': string;
}

export type TranslationKey = keyof TranslationCatalog;
