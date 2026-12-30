import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { generateStructuredPrompt } from '../../core/annotations';
import { computeLineDiff } from '../../core/diff';
import type {
  AiActionKind,
  AiActionResult,
  Annotation,
  AnnotationSeverity,
  AnnotationTarget,
  AppSettings,
  McpStatus,
  TabState,
} from '../../core/types';
import type { NewAnnotationInput } from '../../shared/ipc';
import type { TranslationKey } from '../../shared/i18n';
import { useI18n } from '../i18n/I18nContext';
import type { InspectorTabId } from '../state/useAppStore';

interface InspectorPanelProps {
  open: boolean;
  activeTabId: InspectorTabId;
  activeFileTab: TabState | null;
  rootPath: string | null;
  annotations: Annotation[];
  mcpStatus: McpStatus;
  settings: AppSettings;
  aiLoading: boolean;
  aiResult: AiActionResult | null;
  onToggleOpen: () => void;
  onSelectInspectorTab: (tab: InspectorTabId) => void;
  onAddAnnotation: (input: NewAnnotationInput) => Promise<Annotation>;
  onResolveAnnotation: (id: string, resolved: boolean) => Promise<void>;
  onDeleteAnnotation: (id: string) => Promise<void>;
  onOpenDiffView: () => void;
  onOpenSettings: () => void;
  onRunAiAction: (action: AiActionKind, customPrompt?: string) => Promise<void>;
  onApplyAiProposal: () => void;
}

function buildTargetFromTab(tab: TabState): AnnotationTarget {
  const sel = tab.selection;
  if (tab.kind === 'csv') {
    const row = sel.type === 'cell' && sel.csvRow !== undefined ? sel.csvRow : 0;
    const col = sel.type === 'cell' && sel.csvCol !== undefined ? sel.csvCol : 0;
    const columnName =
      sel.type === 'cell' && sel.csvColumnName
        ? sel.csvColumnName
        : `Column ${col}`;
    return {
      kind: 'csv-cell',
      row,
      col,
      columnName,
      snippet: sel.selectedText,
    };
  }
  if (tab.kind === 'markdown') {
    const paragraphIndex =
      sel.type === 'paragraph' && sel.paragraphIndex !== undefined
        ? sel.paragraphIndex
        : 0;
    return {
      kind: 'md-paragraph',
      paragraphIndex,
      snippet: sel.selectedText,
    };
  }
  const startLine =
    sel.type === 'lines' && sel.startLine !== undefined ? sel.startLine : 1;
  const endLine =
    sel.type === 'lines' && sel.endLine !== undefined ? sel.endLine : startLine;
  return {
    kind: 'line-range',
    startLine,
    endLine,
    snippet: sel.selectedText,
  };
}

function formatTargetLabel(
  target: AnnotationTarget,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
  if (target.kind === 'csv-cell') {
    return t('status.selectionCell', {
      row: target.row + 1,
      col: target.columnName,
    });
  }
  if (target.kind === 'md-paragraph') {
    return t('status.selectionParagraph', { index: target.paragraphIndex + 1 });
  }
  return target.startLine === target.endLine
    ? t('status.selectionLine', { line: target.startLine })
    : t('status.selectionLines', { start: target.startLine, end: target.endLine });
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  open,
  activeTabId,
  activeFileTab,
  rootPath,
  annotations,
  mcpStatus,
  settings,
  aiLoading,
  aiResult,
  onToggleOpen,
  onSelectInspectorTab,
  onAddAnnotation,
  onResolveAnnotation,
  onDeleteAnnotation,
  onOpenDiffView,
  onOpenSettings,
  onRunAiAction,
  onApplyAiProposal,
}) => {
  const { t } = useI18n();
  const [severity, setSeverity] = useState<AnnotationSeverity>('fix');
  const [body, setBody] = useState('');
  const [annFilter, setAnnFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [promptFormat, setPromptFormat] = useState<'markdown' | 'json'>('markdown');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [copiedTunnel, setCopiedTunnel] = useState(false);
  const [copiedRemote, setCopiedRemote] = useState(false);
  const [copiedVaultToken, setCopiedVaultToken] = useState(false);
  const [tunnelProvider, setTunnelProvider] = useState<'tailscale' | 'cloudflared'>('tailscale');

  const [aiAction, setAiAction] = useState<AiActionKind>('review');
  const [customPrompt, setCustomPrompt] = useState('');

  const fileAnnotations = useMemo(() => {
    const base = activeFileTab
      ? annotations.filter((a) => a.filePath === activeFileTab.filePath)
      : annotations;
    if (annFilter === 'all') return base;
    return base.filter((a) => a.status === annFilter);
  }, [annotations, activeFileTab, annFilter]);

  const structuredPrompt = useMemo(() => {
    const relevant = activeFileTab
      ? annotations.filter(
          (a) => a.filePath === activeFileTab.filePath && a.status === 'open'
        )
      : annotations.filter((a) => a.status === 'open');
    return generateStructuredPrompt({
      annotations: relevant,
      activeTab: activeFileTab
        ? {
            relativePath: activeFileTab.relativePath,
            kind: activeFileTab.kind,
            encoding: activeFileTab.encoding,
            content: activeFileTab.content,
            selection: activeFileTab.selection,
          }
        : undefined,
      workspaceRoot: rootPath ?? undefined,
      format: promptFormat,
    });
  }, [annotations, activeFileTab, rootPath, promptFormat]);

  const diffSummary = useMemo(() => {
    if (!activeFileTab) return null;
    const before =
      !activeFileTab.dirty && activeFileTab.previousDiskContent !== null
        ? activeFileTab.previousDiskContent
        : activeFileTab.diskContent;
    const after =
      !activeFileTab.dirty && activeFileTab.previousDiskContent !== null
        ? activeFileTab.diskContent
        : activeFileTab.content;
    return computeLineDiff(before, after);
  }, [activeFileTab]);

  if (!open) {
    return (
      <aside
        className="inspector collapsed"
        data-testid="inspector-panel"
        aria-label={t('inspector.ariaLabel')}
      >
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleOpen}
          title={t('inspector.expand')}
          aria-label={t('inspector.expand')}
          data-testid="inspector-toggle-btn"
        >
          <PanelRightOpen size={15} />
        </button>
      </aside>
    );
  }

  const handleSubmitAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFileTab || !body.trim()) return;
    const target = buildTargetFromTab(activeFileTab);
    await onAddAnnotation({
      filePath: activeFileTab.filePath,
      relativePath: activeFileTab.relativePath,
      target,
      severity,
      body: body.trim(),
      author: 'user',
    });
    setBody('');
  };

  const handleCopyPrompt = async () => {
    await navigator.clipboard.writeText(structuredPrompt);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const mcpClientConfig = JSON.stringify(
    {
      mcpServers: {
        quillview: {
          command: 'quillview-mcp',
          env: {
            QUILLVIEW_MCP_URL: mcpStatus.endpointUrl,
          },
        },
      },
    },
    null,
    2
  );

  const handleCopyMcp = async () => {
    await navigator.clipboard.writeText(mcpClientConfig);
    setCopiedMcp(true);
    setTimeout(() => setCopiedMcp(false), 1800);
  };

  const hasAuthToken = settings.mcpAuthToken.trim().length > 0;
  const activeMcpPort = mcpStatus.port || 39420;
  const tunnelCommand =
    tunnelProvider === 'tailscale'
      ? `tailscale funnel ${activeMcpPort}`
      : `cloudflared tunnel --url http://127.0.0.1:${activeMcpPort}`;
  const defaultPlaceholderUrl =
    tunnelProvider === 'tailscale'
      ? 'https://<machine>.<tailnet>.ts.net/mcp'
      : 'https://<your-tunnel>.trycloudflare.com/mcp';
  const remoteEndpoint = settings.mcpPublicUrl.trim() || defaultPlaceholderUrl;
  const remoteSetupPrompt = t('inspector.mcpRemotePromptTemplate', {
    url: remoteEndpoint,
  });

  const handleCopyTunnel = async () => {
    await navigator.clipboard.writeText(tunnelCommand);
    setCopiedTunnel(true);
    setTimeout(() => setCopiedTunnel(false), 1800);
  };

  const handleCopyRemote = async () => {
    await navigator.clipboard.writeText(remoteSetupPrompt);
    setCopiedRemote(true);
    setTimeout(() => setCopiedRemote(false), 1800);
  };

  const handleCopyVaultToken = async () => {
    const token = settings.mcpAuthToken.trim();
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopiedVaultToken(true);
    setTimeout(() => setCopiedVaultToken(false), 1800);
  };

  return (
    <aside
      className="inspector"
      data-testid="inspector-panel"
      aria-label={t('inspector.ariaLabel')}
    >
      <div className="sidebar-header">
        <span className="sidebar-title">{t('inspector.title')}</span>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleOpen}
          title={t('inspector.collapse')}
          aria-label={t('inspector.collapse')}
          data-testid="inspector-toggle-btn"
        >
          <PanelRightClose size={15} />
        </button>
      </div>

      <div className="inspector-tabs" role="tablist">
        {(
          [
            ['review', t('inspector.tabReview')],
            ['diff', t('inspector.tabDiff')],
            ['ai', t('inspector.tabAi')],
            ['mcp', t('inspector.tabMcp')],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTabId === id}
            className={`inspector-tab-btn${activeTabId === id ? ' active' : ''}`}
            onClick={() => onSelectInspectorTab(id)}
            data-testid={`inspector-tab-${id}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="inspector-body">
        {activeTabId === 'review' && (
          <>
            <form className="inspector-section" onSubmit={(e) => void handleSubmitAnnotation(e)}>
              <div className="inspector-section-title">
                <span>{t('inspector.addAnnotation')}</span>
                {activeFileTab && (
                  <span style={{ fontWeight: 500, textTransform: 'none' }}>
                    {formatTargetLabel(buildTargetFromTab(activeFileTab), t)}
                  </span>
                )}
              </div>

              <select
                className="select-input"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as AnnotationSeverity)}
                aria-label={t('inspector.severityAria')}
                data-testid="annotation-severity-select"
              >
                <option value="fix">{t('inspector.severityFix')}</option>
                <option value="question">{t('inspector.severityQuestion')}</option>
                <option value="refactor">{t('inspector.severityRefactor')}</option>
                <option value="note">{t('inspector.severityNote')}</option>
              </select>

              <textarea
                className="inspector-textarea"
                placeholder={
                  activeFileTab
                    ? t('inspector.annotationPlaceholder')
                    : t('inspector.annotationDisabledPlaceholder')
                }
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={!activeFileTab}
                data-testid="annotation-input"
              />

              <button
                type="submit"
                className="btn btn-primary"
                disabled={!activeFileTab || !body.trim()}
                data-testid="annotation-submit-btn"
              >
                {t('inspector.addAnnotation')}
              </button>
            </form>

            <div className="inspector-section">
              <div className="inspector-section-title">
                <span>{t('inspector.annotationsCount', { count: fileAnnotations.length })}</span>
                <div className="segmented">
                  {(
                    [
                      ['all', t('inspector.filterAll')],
                      ['open', t('inspector.filterOpen')],
                      ['resolved', t('inspector.filterResolved')],
                    ] as const
                  ).map(([f, label]) => (
                    <button
                      key={f}
                      type="button"
                      className={annFilter === f ? 'active' : ''}
                      onClick={() => setAnnFilter(f)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {fileAnnotations.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  {t('inspector.noAnnotations')}
                </div>
              ) : (
                fileAnnotations.map((ann) => (
                  <div
                    key={ann.id}
                    className={`annotation-card${
                      ann.status === 'resolved' ? ' resolved' : ''
                    }`}
                    data-testid={`annotation-card-${ann.id}`}
                  >
                    <div className="annotation-meta">
                      <span className={`severity-badge severity-${ann.severity}`}>
                        {ann.severity}
                      </span>
                      <span>{formatTargetLabel(ann.target, t)}</span>
                      <span>{ann.author}</span>
                    </div>
                    <div style={{ fontSize: '12.5px', whiteSpace: 'pre-wrap' }}>
                      {ann.body}
                    </div>
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          void onResolveAnnotation(ann.id, ann.status !== 'resolved')
                        }
                        data-testid={`annotation-resolve-${ann.id}`}
                      >
                        <CheckCircle2 size={12} />
                        {ann.status === 'resolved'
                          ? t('inspector.reopen')
                          : t('inspector.resolve')}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void onDeleteAnnotation(ann.id)}
                        aria-label={t('inspector.deleteAnnotationAria')}
                        data-testid={`annotation-delete-${ann.id}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="inspector-section">
              <div className="inspector-section-title">
                <span>{t('inspector.structuredPrompt')}</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={promptFormat === 'markdown' ? 'active' : ''}
                    onClick={() => setPromptFormat('markdown')}
                    data-testid="prompt-format-markdown"
                  >
                    MD
                  </button>
                  <button
                    type="button"
                    className={promptFormat === 'json' ? 'active' : ''}
                    onClick={() => setPromptFormat('json')}
                    data-testid="prompt-format-json"
                  >
                    JSON
                  </button>
                </div>
              </div>

              <pre
                className="prompt-preview"
                data-testid="structured-prompt-preview"
              >
                {structuredPrompt}
              </pre>

              <button
                type="button"
                className="btn"
                onClick={() => void handleCopyPrompt()}
                data-testid="copy-prompt-btn"
              >
                <Copy size={13} />
                {copiedPrompt ? t('inspector.copiedPrompt') : t('inspector.copyPrompt')}
              </button>
            </div>
          </>
        )}

        {activeTabId === 'diff' && (
          <div className="inspector-section" data-testid="inspector-diff-panel">
            <div className="inspector-section-title">
              <span>{t('inspector.diffSummary')}</span>
            </div>
            {!activeFileTab || !diffSummary ? (
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                {t('inspector.diffEmptyHint')}
              </div>
            ) : (
              <>
                <div className="diff-stats">
                  <span className="diff-stat-add">
                    {t('inspector.diffAdded', { count: diffSummary.stats.added })}
                  </span>
                  <span className="diff-stat-rem">
                    {t('inspector.diffRemoved', { count: diffSummary.stats.removed })}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {t('inspector.diffChangedHunks', { count: diffSummary.hunks.length })}
                </div>
                {diffSummary.hunks.map((hunk, idx) => (
                  <div key={idx} className="annotation-card">
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                      @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onOpenDiffView}
                  data-testid="inspector-open-diff-btn"
                >
                  {t('inspector.openDiffView')}
                </button>
              </>
            )}
          </div>
        )}

        {activeTabId === 'ai' && (
          <div className="inspector-section" data-testid="inspector-ai-panel">
            <div className="inspector-section-title">
              <span>{t('inspector.aiTitle')}</span>
              <Sparkles size={13} />
            </div>

            <select
              className="select-input"
              value={aiAction}
              onChange={(e) => setAiAction(e.target.value as AiActionKind)}
              aria-label={t('inspector.aiKindAria')}
              data-testid="ai-action-select"
            >
              <option value="explain">{t('inspector.aiExplain')}</option>
              <option value="review">{t('inspector.aiReview')}</option>
              <option value="improve">{t('inspector.aiImprove')}</option>
              <option value="fix-annotations">{t('inspector.aiFixAnnotations')}</option>
              <option value="custom">{t('inspector.aiCustom')}</option>
            </select>

            <textarea
              className="inspector-textarea"
              placeholder={
                aiAction === 'custom'
                  ? t('inspector.aiCustomPlaceholder')
                  : t('inspector.aiOptionalPlaceholder')
              }
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              data-testid="ai-custom-prompt"
            />

            <button
              type="button"
              className="btn btn-primary"
              disabled={!activeFileTab || aiLoading}
              onClick={() => void onRunAiAction(aiAction, customPrompt)}
              data-testid="run-ai-action-btn"
            >
              <Play size={13} />
              {aiLoading ? t('inspector.aiRunning') : t('inspector.aiRun')}
            </button>

            {aiResult && (
              <div className="annotation-card" data-testid="ai-result-card">
                {!aiResult.ok ? (
                  <div style={{ color: 'var(--danger)' }} data-testid="ai-result-error">
                    {aiResult.error || t('inspector.aiFailed')}
                  </div>
                ) : (
                  <>
                    <div className="annotation-meta">
                      <span>
                        {t('inspector.aiProviderLabel', { provider: aiResult.provider })}
                      </span>
                      {aiResult.diff && (
                        <span>
                          +{aiResult.diff.stats.added} / -{aiResult.diff.stats.removed}
                        </span>
                      )}
                    </div>
                    <div
                      style={{ fontSize: '12px', whiteSpace: 'pre-wrap' }}
                      data-testid="ai-result-summary"
                    >
                      {aiResult.summary}
                    </div>
                    {aiResult.proposedContent !== undefined && (
                      <>
                        <pre className="prompt-preview" data-testid="ai-result-diff-preview">
                          {aiResult.diff
                            ? aiResult.diff.lines
                                .filter((l) => l.kind !== 'unchanged')
                                .slice(0, 40)
                                .map(
                                  (l) =>
                                    `${l.kind === 'added' ? '+' : '-'} ${l.text}`
                                )
                                .join('\n') || t('inspector.aiNoLineChanges')
                            : aiResult.proposedContent.slice(0, 400)}
                        </pre>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={onApplyAiProposal}
                          data-testid="apply-ai-proposal-btn"
                        >
                          {t('inspector.aiApply')}
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {activeTabId === 'mcp' && (
          <>
            <div className="inspector-section" data-testid="inspector-mcp-panel">
              <div className="inspector-section-title">
                <span>{t('inspector.mcpTitle')}</span>
                <span
                  style={{
                    color: mcpStatus.running ? 'var(--success)' : 'var(--danger)',
                  }}
                  data-testid="mcp-status-label"
                >
                  {mcpStatus.running
                    ? t('inspector.mcpRunning', {
                        host: mcpStatus.host,
                        port: mcpStatus.port,
                      })
                    : t('inspector.mcpStopped')}
                </span>
              </div>

              <div
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '11px',
                  wordBreak: 'break-all',
                  color: 'var(--text-secondary)',
                }}
                data-testid="mcp-endpoint-url"
              >
                {mcpStatus.endpointUrl}
              </div>

              <button
                type="button"
                className="btn"
                onClick={() => void handleCopyMcp()}
                data-testid="copy-mcp-config-btn"
              >
                <Copy size={13} />
                {copiedMcp ? t('inspector.mcpCopiedConfig') : t('inspector.mcpCopyConfig')}
              </button>
            </div>

            <div className="inspector-section" data-testid="inspector-mcp-remote-panel">
              <div className="inspector-section-title">
                <span>{t('inspector.mcpRemoteTitle')}</span>
                <span
                  style={{
                    color: hasAuthToken ? 'var(--success)' : 'var(--text-muted)',
                  }}
                  data-testid="mcp-auth-badge"
                >
                  {hasAuthToken
                    ? t('inspector.mcpAuthProtected')
                    : t('inspector.mcpAuthLocalOnly')}
                </span>
              </div>

              <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                {t('inspector.mcpRemoteHint')}
              </div>

              <div className="inspector-section-title">
                <span>{t('inspector.mcpTunnelCommandLabel')}</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={tunnelProvider === 'tailscale' ? 'active' : ''}
                    onClick={() => setTunnelProvider('tailscale')}
                    data-testid="mcp-tunnel-tailscale"
                  >
                    Tailscale
                  </button>
                  <button
                    type="button"
                    className={tunnelProvider === 'cloudflared' ? 'active' : ''}
                    onClick={() => setTunnelProvider('cloudflared')}
                    data-testid="mcp-tunnel-cloudflared"
                  >
                    Cloudflare
                  </button>
                </div>
              </div>
              <pre className="prompt-preview" data-testid="mcp-tunnel-command">
                {tunnelCommand}
              </pre>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleCopyTunnel()}
                  data-testid="copy-mcp-tunnel-btn"
                >
                  <Copy size={13} />
                  {copiedTunnel
                    ? t('inspector.mcpCopiedTunnel')
                    : t('inspector.mcpCopyTunnel')}
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleCopyRemote()}
                  data-testid="copy-mcp-remote-config-btn"
                >
                  <Copy size={13} />
                  {copiedRemote
                    ? t('inspector.mcpCopiedRemoteConfig')
                    : t('inspector.mcpCopyRemoteConfig')}
                </button>

                {hasAuthToken ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleCopyVaultToken()}
                    data-testid="copy-mcp-vault-token-btn"
                  >
                    <Copy size={13} />
                    {copiedVaultToken
                      ? t('inspector.mcpCopiedVaultToken')
                      : t('inspector.mcpCopyVaultToken')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    onClick={onOpenSettings}
                    data-testid="mcp-configure-token-btn"
                  >
                    {t('inspector.mcpConfigureToken')}
                  </button>
                )}
              </div>
            </div>

            <div className="inspector-section">
              <div className="inspector-section-title">
                <span>
                  {t('inspector.mcpRecentCalls', {
                    count: mcpStatus.recentCalls.length,
                  })}
                </span>
              </div>
              {mcpStatus.recentCalls.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  {t('inspector.mcpNoCalls')}
                </div>
              ) : (
                mcpStatus.recentCalls.map((call) => (
                  <div key={call.id} className="annotation-card">
                    <div className="annotation-meta">
                      <strong>{call.tool}</strong>
                      <span
                        style={{
                          color: call.ok ? 'var(--success)' : 'var(--danger)',
                        }}
                      >
                        {call.ok ? 'OK' : 'ERR'}
                      </span>
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      {call.summary}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
