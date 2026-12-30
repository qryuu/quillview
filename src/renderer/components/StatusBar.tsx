import React from 'react';
import { Globe, Monitor, Moon, Settings, Sun } from 'lucide-react';
import type { EncodingId, McpStatus, TabState, ThemeSetting } from '../../core/types';
import { getLocaleNativeLabel, type TranslationKey } from '../../shared/i18n';
import { useI18n } from '../i18n/I18nContext';

interface StatusBarProps {
  rootPath: string | null;
  activeTab: TabState | null;
  mcpStatus: McpStatus;
  theme: ThemeSetting;
  statusMessage: string | null;
  onToggleTheme: () => void;
  onCycleLocale: () => void;
  onOpenSettings: () => void;
  onOpenMcpTab: () => void;
}

function formatSelection(
  tab: TabState | null,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
  if (!tab) return t('status.noFile');
  const sel = tab.selection;
  if (sel.type === 'cell' && sel.csvRow !== undefined && sel.csvCol !== undefined) {
    return t('status.selectionCell', {
      row: sel.csvRow + 1,
      col: sel.csvColumnName ?? sel.csvCol + 1,
    });
  }
  if (sel.type === 'paragraph' && sel.paragraphIndex !== undefined) {
    return t('status.selectionParagraph', { index: sel.paragraphIndex + 1 });
  }
  if (sel.type === 'lines' && sel.startLine !== undefined) {
    if (sel.endLine && sel.endLine !== sel.startLine) {
      return t('status.selectionLines', { start: sel.startLine, end: sel.endLine });
    }
    return t('status.selectionLine', { line: sel.startLine });
  }
  return t('status.ready');
}

function formatEncoding(encoding: EncodingId): string {
  if (encoding === 'utf-8-bom') return 'UTF-8 BOM';
  if (encoding === 'shift_jis') return 'Shift_JIS';
  return 'UTF-8';
}

export const StatusBar: React.FC<StatusBarProps> = ({
  rootPath,
  activeTab,
  mcpStatus,
  theme,
  statusMessage,
  onToggleTheme,
  onCycleLocale,
  onOpenSettings,
  onOpenMcpTab,
}) => {
  const { locale, t } = useI18n();
  const currentThemeLabel =
    theme === 'system'
      ? t('status.themeSystem')
      : theme === 'light'
        ? t('status.themeLight')
        : t('status.themeDark');
  const nextThemeLabel =
    theme === 'system'
      ? t('status.themeLight')
      : theme === 'light'
        ? t('status.themeDark')
        : t('status.themeSystem');

  return (
    <footer className="statusbar" data-testid="statusbar">
      <div className="statusbar-group">
        <span
          className="status-pill"
          title={rootPath ?? ''}
          data-testid="status-workspace"
        >
          {rootPath ? rootPath.split(/[\\/]/).pop() || rootPath : t('status.noWorkspace')}
        </span>
        <span data-testid="status-selection">{formatSelection(activeTab, t)}</span>
        {statusMessage && (
          <span style={{ color: 'var(--accent)' }} data-testid="status-message">
            {statusMessage}
          </span>
        )}
      </div>

      <div className="statusbar-group">
        {activeTab && (
          <>
            <span className="status-pill" data-testid="status-encoding">
              {formatEncoding(activeTab.encoding)}
            </span>
            <span className="status-pill" data-testid="status-line-ending">
              {activeTab.lineEnding}
            </span>
          </>
        )}

        <button
          type="button"
          className="status-pill"
          onClick={onOpenMcpTab}
          data-testid="status-mcp-pill"
          title={mcpStatus.endpointUrl}
        >
          <span className={`status-dot${mcpStatus.running ? ' online' : ''}`} />
          MCP :{mcpStatus.port}
        </button>

        <button
          type="button"
          className="status-pill"
          onClick={onCycleLocale}
          data-testid="locale-toggle-btn"
          title={t('status.languageToggleTitle')}
          aria-label={t('status.languageToggleAria')}
        >
          <Globe size={12} />
          {getLocaleNativeLabel(locale)}
        </button>

        <button
          type="button"
          className="status-pill"
          onClick={onToggleTheme}
          data-testid="theme-toggle-btn"
          title={t('status.themeSwitchTitle', { theme: nextThemeLabel })}
          aria-label={t('status.themeToggleAria')}
        >
          {theme === 'system' ? (
            <Monitor size={12} />
          ) : theme === 'light' ? (
            <Sun size={12} />
          ) : (
            <Moon size={12} />
          )}
          {currentThemeLabel}
        </button>

        <button
          type="button"
          className="status-pill"
          onClick={onOpenSettings}
          data-testid="open-settings-btn"
          aria-label={t('status.openSettingsAria')}
        >
          <Settings size={12} />
          {t('status.settings')}
        </button>
      </div>
    </footer>
  );
};
