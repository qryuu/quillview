import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  GitCompare,
  Info,
  RefreshCw,
  Save,
} from 'lucide-react';
import type { EncodingId } from '../core/types';
import { CodeLineEditor } from './components/CodeLineEditor';
import { CsvVirtualGrid } from './components/CsvVirtualGrid';
import { DiffOverlay } from './components/DiffOverlay';
import { InspectorPanel } from './components/InspectorPanel';
import { MarkdownPane } from './components/MarkdownPane';
import { SettingsModal } from './components/SettingsModal';
import { SidebarTree } from './components/SidebarTree';
import { StatusBar } from './components/StatusBar';
import { TabBar } from './components/TabBar';
import { I18nProvider, useI18n } from './i18n/I18nContext';
import { useAppStore } from './state/useAppStore';

export const App: React.FC = () => {
  const store = useAppStore();

  return (
    <I18nProvider localeSetting={store.settings.locale}>
      <AppShell store={store} />
    </I18nProvider>
  );
};

interface AppShellProps {
  store: ReturnType<typeof useAppStore>;
}

const AppShell: React.FC<AppShellProps> = ({ store }) => {
  const { t } = useI18n();
  const lossyDialogRef = useRef<HTMLDialogElement | null>(null);
  const [rereadTarget, setRereadTarget] = useState<EncodingId>('utf-8');

  useEffect(() => {
    if (store.activeTab) {
      setRereadTarget(store.activeTab.encoding);
    }
  }, [store.activeTab?.id, store.activeTab?.encoding]);

  useEffect(() => {
    const dialog = lossyDialogRef.current;
    if (!dialog) return;
    if (store.lossyPrompt && !dialog.open) {
      dialog.showModal();
    } else if (!store.lossyPrompt && dialog.open) {
      dialog.close();
    }
  }, [store.lossyPrompt]);

  const { activeTab } = store;

  return (
    <div className="app-shell" data-testid="app-shell">
      <div className="app-body">
        <SidebarTree
          rootPath={store.rootPath}
          tree={store.tree}
          activeFilePath={activeTab?.filePath ?? null}
          open={store.leftOpen}
          onToggleOpen={() => store.setLeftOpen(!store.leftOpen)}
          onOpenFolder={() => void store.openWorkspaceDialog()}
          onSelectFile={(filePath) => void store.openFile(filePath)}
        />

        <main className="center-workspace" data-testid="center-workspace">
          <TabBar
            tabs={store.tabs}
            activeTabId={store.activeTabId}
            onSelectTab={(id) => void store.setActiveTab(id)}
            onCloseTab={(id) => void store.closeTab(id)}
          />

          {activeTab && (
            <div className="action-toolbar" data-testid="action-toolbar">
              <div className="toolbar-group">
                {activeTab.kind === 'markdown' && (
                  <div className="segmented" role="group" aria-label={t('toolbar.mdModeAria')}>
                    {(['view', 'split', 'edit'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={store.markdownMode === m ? 'active' : ''}
                        onClick={() => store.setMarkdownMode(m)}
                        data-testid={`mode-md-${m}`}
                      >
                        {m === 'view'
                          ? t('toolbar.mdView')
                          : m === 'split'
                            ? t('toolbar.mdSplit')
                            : t('toolbar.mdEdit')}
                      </button>
                    ))}
                  </div>
                )}

                {activeTab.kind === 'code' && (
                  <div className="segmented" role="group" aria-label={t('toolbar.codeModeAria')}>
                    {(['highlight', 'edit'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={store.codeMode === m ? 'active' : ''}
                        onClick={() => store.setCodeMode(m)}
                        data-testid={`mode-code-${m}`}
                      >
                        {m === 'highlight'
                          ? t('toolbar.codeHighlight')
                          : t('toolbar.codeEdit')}
                      </button>
                    ))}
                  </div>
                )}

                {activeTab.kind === 'csv' && (
                  <span
                    className="status-pill"
                    style={{ fontWeight: 600 }}
                    data-testid="mode-csv-grid"
                  >
                    {t('toolbar.csvGrid')}
                  </span>
                )}

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void store.saveTab(activeTab.id)}
                  data-testid="save-btn"
                  title={t('toolbar.saveTitle')}
                >
                  <Save size={13} />
                  {activeTab.isVirtual ? t('toolbar.saveAs') : t('toolbar.save')}
                </button>
              </div>

              <div className="toolbar-group">
                <label
                  htmlFor="toolbar-encoding-select"
                  style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}
                >
                  {t('toolbar.encodingLabel')}
                </label>
                <select
                  id="toolbar-encoding-select"
                  className="select-input"
                  value={activeTab.encoding}
                  onChange={(e) =>
                    void store.changeEncoding(activeTab.id, e.target.value as EncodingId)
                  }
                  data-testid="encoding-select"
                >
                  <option value="utf-8">UTF-8</option>
                  <option value="utf-8-bom">UTF-8 BOM</option>
                  <option value="shift_jis">Shift_JIS</option>
                </select>

                <select
                  className="select-input"
                  value={rereadTarget}
                  onChange={(e) => setRereadTarget(e.target.value as EncodingId)}
                  aria-label={t('toolbar.rereadSelectAria')}
                  data-testid="reread-encoding-select"
                >
                  <option value="utf-8">UTF-8</option>
                  <option value="utf-8-bom">UTF-8 BOM</option>
                  <option value="shift_jis">Shift_JIS</option>
                </select>

                <button
                  type="button"
                  className="btn"
                  onClick={() => void store.reloadWithEncoding(activeTab.id, rereadTarget)}
                  title={t('toolbar.rereadTitle')}
                  data-testid="reread-encoding-btn"
                >
                  <RefreshCw size={12} />
                  {t('toolbar.reread')}
                </button>

                <button
                  type="button"
                  className={`btn${store.showDiff ? ' btn-primary' : ''}`}
                  onClick={() => store.toggleDiff(activeTab.id)}
                  data-testid="diff-toggle-btn"
                >
                  <GitCompare size={13} />
                  {t('toolbar.diff')}
                </button>
              </div>
            </div>
          )}

          {activeTab?.externallyModified && (
            <div
              className="banner banner-warning"
              role="alert"
              data-testid="external-conflict-banner"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle size={15} />
                <span>{t('banner.conflictMessage')}</span>
              </div>
              <div className="banner-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => store.toggleDiff(activeTab.id, true)}
                  data-testid="conflict-view-diff-btn"
                >
                  {t('banner.viewDiff')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void store.reloadFromDisk(activeTab.id)}
                  data-testid="conflict-reload-btn"
                >
                  {t('banner.reload')}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void store.dismissExternalChange(activeTab.id)}
                  data-testid="conflict-keep-btn"
                >
                  {t('banner.keepBuffer')}
                </button>
              </div>
            </div>
          )}

          {activeTab &&
            !activeTab.externallyModified &&
            !activeTab.dirty &&
            store.showAutoReloadNotice && (
              <div
                className="banner banner-info"
                role="status"
                data-testid="external-autoreload-banner"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Info size={15} />
                  <span>
                    {activeTab.previousDiskContent !== null
                      ? t('banner.autoReloadedWithDiff')
                      : t('banner.autoReloaded')}
                  </span>
                </div>
                <div className="banner-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => store.toggleDiff(activeTab.id, true)}
                    data-testid="autoreload-view-diff-btn"
                  >
                    {t('banner.viewDiff')}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => store.dismissAutoReloadNotice(activeTab.id)}
                    data-testid="autoreload-dismiss-btn"
                  >
                    {t('banner.dismiss')}
                  </button>
                </div>
              </div>
            )}

          <div className="viewer-stage">
            {store.loading ? (
              <div className="empty-state">{t('app.loadingWorkspace')}</div>
            ) : !activeTab ? (
              <div className="empty-state" data-testid="empty-workspace-state">
                <h2 style={{ margin: 0, fontSize: '18px', color: 'var(--text-primary)' }}>
                  {t('app.emptyTitle')}
                </h2>
                <p style={{ margin: 0, maxWidth: '420px' }}>
                  {t('app.emptyDescription')}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void store.openWorkspaceDialog()}
                >
                  {t('app.openFolder')}
                </button>
              </div>
            ) : store.showDiff ? (
              <DiffOverlay
                tab={activeTab}
                onClose={() => store.toggleDiff(activeTab.id, false)}
              />
            ) : activeTab.kind === 'markdown' ? (
              <MarkdownPane
                tab={activeTab}
                mode={store.markdownMode}
                theme={store.resolvedTheme}
                onChangeContent={(content) =>
                  store.updateTabContent(activeTab.id, content)
                }
                onSelectParagraph={(sel) =>
                  store.updateTabSelection(activeTab.id, sel)
                }
              />
            ) : activeTab.kind === 'csv' ? (
              <CsvVirtualGrid
                tab={activeTab}
                onChangeContent={(content) =>
                  store.updateTabContent(activeTab.id, content)
                }
                onSelectCell={(sel) => store.updateTabSelection(activeTab.id, sel)}
              />
            ) : (
              <CodeLineEditor
                tab={activeTab}
                mode={store.codeMode}
                onChangeContent={(content) =>
                  store.updateTabContent(activeTab.id, content)
                }
                onSelectLines={(sel) => store.updateTabSelection(activeTab.id, sel)}
              />
            )}
          </div>
        </main>

        <InspectorPanel
          open={store.rightOpen}
          activeTabId={store.inspectorTab}
          activeFileTab={activeTab}
          rootPath={store.rootPath}
          annotations={store.annotations}
          mcpStatus={store.mcpStatus}
          settings={store.settings}
          aiLoading={store.aiLoading}
          aiResult={store.aiResult}
          onToggleOpen={() => store.setRightOpen(!store.rightOpen)}
          onSelectInspectorTab={store.setInspectorTab}
          onAddAnnotation={store.addAnnotation}
          onResolveAnnotation={store.resolveAnnotation}
          onDeleteAnnotation={store.deleteAnnotation}
          onOpenDiffView={() => {
            if (activeTab) store.toggleDiff(activeTab.id, true);
          }}
          onOpenSettings={() => store.setSettingsOpen(true)}
          onRunAiAction={store.runAiAction}
          onApplyAiProposal={store.applyAiProposal}
        />
      </div>

      <StatusBar
        rootPath={store.rootPath}
        activeTab={activeTab}
        mcpStatus={store.mcpStatus}
        theme={store.settings.theme}
        statusMessage={store.statusMessage}
        onToggleTheme={() => void store.toggleTheme()}
        onCycleLocale={() => void store.cycleLocale()}
        onOpenSettings={() => store.setSettingsOpen(true)}
        onOpenMcpTab={() => {
          store.setRightOpen(true);
          store.setInspectorTab('mcp');
        }}
      />

      <SettingsModal
        open={store.settingsOpen}
        settings={store.settings}
        onClose={() => store.setSettingsOpen(false)}
        onSave={store.saveSettings}
      />

      <dialog
        ref={lossyDialogRef}
        className="app-dialog"
        aria-labelledby="lossy-dialog-title"
        data-testid="lossy-confirm-dialog"
        onCancel={(e) => {
          e.preventDefault();
          void store.cancelLossySave();
        }}
      >
        <div className="dialog-header">
          <h1 id="lossy-dialog-title" className="dialog-title">
            {t('lossy.title', { encoding: store.lossyPrompt?.targetEncoding ?? '' })}
          </h1>
        </div>
        <div className="dialog-body">
          <p style={{ margin: 0 }}>
            {t('lossy.descriptionPrefix')}{' '}
            <strong>{store.lossyPrompt?.targetEncoding}</strong>{' '}
            {t('lossy.descriptionSuffix')}
          </p>
          <pre className="prompt-preview" data-testid="lossy-unmappable-chars">
            {store.lossyPrompt?.unmappable.join('  ') ?? ''}
          </pre>
        </div>
        <div className="dialog-footer">
          <button
            type="button"
            className="btn"
            onClick={() => void store.cancelLossySave()}
            data-testid="lossy-cancel-btn"
            autoFocus
          >
            {t('lossy.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void store.confirmLossySave()}
            data-testid="lossy-confirm-btn"
          >
            {t('lossy.confirm')}
          </button>
        </div>
      </dialog>
    </div>
  );
};
