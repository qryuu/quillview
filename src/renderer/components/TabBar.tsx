import React from 'react';
import { X } from 'lucide-react';
import type { EncodingId, TabState } from '../../core/types';
import { useI18n } from '../i18n/I18nContext';

interface TabBarProps {
  tabs: TabState[];
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
}

function formatEncodingPill(encoding: EncodingId): string {
  if (encoding === 'utf-8-bom') return 'UTF-8 BOM';
  if (encoding === 'shift_jis') return 'Shift_JIS';
  return 'UTF-8';
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
}) => {
  const { t } = useI18n();

  return (
    <div className="tabbar" role="tablist" aria-label={t('tabbar.ariaLabel')} data-testid="tabbar">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            className={`tab-item${isActive ? ' active' : ''}`}
            onClick={() => onSelectTab(tab.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectTab(tab.id);
              }
            }}
            data-testid={`tab-item-${tab.relativePath}`}
            title={tab.relativePath}
          >
            {tab.dirty && (
              <span
                className="tab-dirty-dot"
                aria-label={t('tabbar.unsavedChanges')}
                data-testid={`tab-dirty-${tab.relativePath}`}
              >
                ●
              </span>
            )}
            <span className="tab-name">{tab.fileName}</span>
            {tab.isVirtual && (
              <span
                className="tab-encoding-pill"
                style={{ color: 'var(--accent)' }}
                data-testid={`tab-preview-badge-${tab.fileName}`}
              >
                {t('tabbar.previewBadge')}
              </span>
            )}
            {tab.isExternal && !tab.isVirtual && (
              <span
                className="tab-encoding-pill"
                data-testid={`tab-external-badge-${tab.fileName}`}
              >
                {t('tabbar.externalBadge')}
              </span>
            )}
            <span className="tab-encoding-pill" data-testid={`tab-encoding-${tab.relativePath}`}>
              {formatEncodingPill(tab.encoding)}
            </span>
            {tab.externallyModified && (
              <span className="tab-conflict-badge" title={t('tabbar.modifiedExternally')}>
                !
              </span>
            )}
            <button
              type="button"
              className="tab-close-btn"
              aria-label={t('tabbar.closeFile', { fileName: tab.fileName })}
              data-testid={`tab-close-${tab.relativePath}`}
              onClick={(e) => {
                e.stopPropagation();
                onCloseTab(tab.id);
              }}
            >
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
