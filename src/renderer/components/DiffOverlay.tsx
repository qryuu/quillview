import React, { useMemo, useState } from 'react';
import { computeLineDiff } from '../../core/diff';
import type { TabState } from '../../core/types';
import { useI18n } from '../i18n/I18nContext';

interface DiffOverlayProps {
  tab: TabState;
  onClose: () => void;
}

export const DiffOverlay: React.FC<DiffOverlayProps> = ({ tab, onClose }) => {
  const { t } = useI18n();
  const [layoutMode, setLayoutMode] = useState<'unified' | 'split'>('unified');

  const { beforeLabel, afterLabel, beforeText, afterText } = useMemo(() => {
    if (!tab.dirty && tab.previousDiskContent !== null) {
      return {
        beforeLabel: t('diff.previousDisk'),
        afterLabel: t('diff.currentDiskAutoReloaded'),
        beforeText: tab.previousDiskContent,
        afterText: tab.diskContent,
      };
    }
    if (tab.externallyModified) {
      return {
        beforeLabel: t('diff.diskExternal'),
        afterLabel: t('diff.unsavedBuffer'),
        beforeText: tab.diskContent,
        afterText: tab.content,
      };
    }
    return {
      beforeLabel: t('diff.disk'),
      afterLabel: t('diff.currentBuffer'),
      beforeText: tab.diskContent,
      afterText: tab.content,
    };
  }, [tab.dirty, tab.previousDiskContent, tab.diskContent, tab.content, tab.externallyModified, t]);

  const diff = useMemo(
    () => computeLineDiff(beforeText, afterText),
    [beforeText, afterText]
  );

  return (
    <div className="diff-overlay" data-testid="diff-overlay">
      <div className="diff-overlay-header">
        <div className="diff-stats">
          <span>
            {beforeLabel} → {afterLabel}
          </span>
          <span className="diff-stat-add" data-testid="diff-added-count">
            +{diff.stats.added}
          </span>
          <span className="diff-stat-rem" data-testid="diff-removed-count">
            -{diff.stats.removed}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>
            {diff.hunks.length === 1
              ? t('diff.hunkSingular', { count: diff.hunks.length })
              : t('diff.hunkPlural', { count: diff.hunks.length })}
          </span>
        </div>

        <div className="toolbar-group">
          <div className="segmented" role="group" aria-label={t('diff.viewModeAria')}>
            <button
              type="button"
              className={layoutMode === 'unified' ? 'active' : ''}
              onClick={() => setLayoutMode('unified')}
            >
              {t('diff.unified')}
            </button>
            <button
              type="button"
              className={layoutMode === 'split' ? 'active' : ''}
              onClick={() => setLayoutMode('split')}
            >
              {t('diff.split')}
            </button>
          </div>
          <button
            type="button"
            className="btn"
            onClick={onClose}
            data-testid="diff-close-btn"
          >
            {t('diff.close')}
          </button>
        </div>
      </div>

      {diff.stats.added === 0 && diff.stats.removed === 0 ? (
        <div className="empty-state" data-testid="diff-empty">
          {t('diff.noDifferences', { before: beforeLabel, after: afterLabel })}
        </div>
      ) : layoutMode === 'unified' ? (
        <div className="diff-scroll" data-testid="diff-lines">
          {diff.lines.map((line, idx) => (
            <div
              key={idx}
              className={`diff-row ${line.kind}`}
              data-testid={`diff-line-${line.kind}`}
            >
              <span className="diff-ln">{line.oldLineNo ?? ''}</span>
              <span className="diff-ln">{line.newLineNo ?? ''}</span>
              <span className="diff-sign">
                {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
              </span>
              <span>{line.text || '\u00A0'}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="diff-scroll" style={{ display: 'flex', minWidth: 0 }} data-testid="diff-lines">
          <div style={{ flex: 1, minWidth: 0, overflowX: 'auto', borderRight: '1px solid var(--border-subtle)' }}>
            {diff.lines
              .filter((l) => l.kind !== 'added')
              .map((line, idx) => (
                <div key={idx} className={`diff-row ${line.kind}`}>
                  <span className="diff-ln">{line.oldLineNo ?? ''}</span>
                  <span className="diff-sign">{line.kind === 'removed' ? '-' : ' '}</span>
                  <span>{line.text || '\u00A0'}</span>
                </div>
              ))}
          </div>
          <div style={{ flex: 1, minWidth: 0, overflowX: 'auto' }}>
            {diff.lines
              .filter((l) => l.kind !== 'removed')
              .map((line, idx) => (
                <div key={idx} className={`diff-row ${line.kind}`}>
                  <span className="diff-ln">{line.newLineNo ?? ''}</span>
                  <span className="diff-sign">{line.kind === 'added' ? '+' : ' '}</span>
                  <span>{line.text || '\u00A0'}</span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
