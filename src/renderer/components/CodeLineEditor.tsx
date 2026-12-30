import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeLineDiff } from '../../core/diff';
import { tokenizeDocument } from '../../core/highlighter';
import type { SelectionState, TabState } from '../../core/types';
import { useI18n } from '../i18n/I18nContext';
import type { CodeViewMode } from '../state/useAppStore';

interface CodeLineEditorProps {
  tab: TabState;
  mode: CodeViewMode;
  onChangeContent: (content: string) => void;
  onSelectLines: (selection: SelectionState) => void;
}

export const CodeLineEditor: React.FC<CodeLineEditorProps> = ({
  tab,
  mode,
  onChangeContent,
  onSelectLines,
}) => {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [anchorLine, setAnchorLine] = useState<number | null>(null);
  const [editingLine, setEditingLine] = useState<{ lineNo: number; value: string } | null>(
    null
  );

  const lines = useMemo(() => tab.content.replace(/\r\n/g, '\n').split('\n'), [tab.content]);

  const tokenizedLines = useMemo(
    () => tokenizeDocument(tab.content, tab.language),
    [tab.content, tab.language]
  );

  // Inline diff markers: compare previousDiskContent -> diskContent after auto-reload,
  // or diskContent -> content when dirty
  const diffGutter = useMemo(() => {
    const addedLines = new Set<number>();
    const removedAfterLine = new Set<number>();

    const baseline =
      !tab.dirty && tab.previousDiskContent !== null
        ? tab.previousDiskContent
        : tab.dirty
          ? tab.diskContent
          : null;

    if (baseline === null) {
      return { addedLines, removedAfterLine };
    }

    const diff = computeLineDiff(baseline, tab.content);
    let lastNewLine = 0;
    for (const d of diff.lines) {
      if (d.kind === 'added' && d.newLineNo !== undefined) {
        addedLines.add(d.newLineNo);
        lastNewLine = d.newLineNo;
      } else if (d.kind === 'unchanged' && d.newLineNo !== undefined) {
        lastNewLine = d.newLineNo;
      } else if (d.kind === 'removed') {
        removedAfterLine.add(Math.max(1, lastNewLine));
      }
    }
    return { addedLines, removedAfterLine };
  }, [tab.content, tab.diskContent, tab.previousDiskContent, tab.dirty]);

  // Scroll selected startLine into view when triggered externally (e.g. MCP open_file_tab)
  useEffect(() => {
    if (mode !== 'highlight') return;
    if (tab.selection.type !== 'lines' || tab.selection.startLine === undefined) return;
    const container = scrollRef.current;
    if (!container) return;
    const targetRow = container.querySelector<HTMLElement>(
      `[data-line-number="${tab.selection.startLine}"]`
    );
    if (targetRow) {
      targetRow.scrollIntoView({ block: 'nearest' });
    }
  }, [mode, tab.selection.type, tab.selection.startLine, tab.id]);

  const handleLineClick = (lineNo: number, e: React.MouseEvent) => {
    let startLine = lineNo;
    let endLine = lineNo;
    if (e.shiftKey && anchorLine !== null) {
      startLine = Math.min(anchorLine, lineNo);
      endLine = Math.max(anchorLine, lineNo);
    } else {
      setAnchorLine(lineNo);
    }
    const selectedText = lines.slice(startLine - 1, endLine).join('\n');
    onSelectLines({
      type: 'lines',
      startLine,
      endLine,
      selectedText,
    });
  };

  const commitLineEdit = () => {
    if (!editingLine) return;
    const { lineNo, value } = editingLine;
    setEditingLine(null);
    if (lines[lineNo - 1] === value) return;
    const nextLines = [...lines];
    nextLines[lineNo - 1] = value;
    const joiner = tab.lineEnding === 'CRLF' ? '\r\n' : '\n';
    onChangeContent(nextLines.join(joiner));
  };

  if (mode === 'edit') {
    return (
      <div className="code-pane" data-testid="code-line-editor">
        <textarea
          className="code-buffer-textarea"
          value={tab.content}
          onChange={(e) => onChangeContent(e.target.value)}
          aria-label={t('code.editorAria')}
          data-testid="code-editor-textarea"
          spellCheck={false}
        />
      </div>
    );
  }

  const selStart = tab.selection.type === 'lines' ? tab.selection.startLine : undefined;
  const selEnd =
    tab.selection.type === 'lines'
      ? (tab.selection.endLine ?? tab.selection.startLine)
      : undefined;

  return (
    <div className="code-pane" data-testid="code-line-editor">
      <div ref={scrollRef} className="code-lines-scroll" data-testid="code-lines-scroll">
        {lines.map((lineText, idx) => {
          const lineNo = idx + 1;
          const isSelected =
            selStart !== undefined &&
            selEnd !== undefined &&
            lineNo >= selStart &&
            lineNo <= selEnd;
          const isAdded = diffGutter.addedLines.has(lineNo);
          const hasRemoved = diffGutter.removedAfterLine.has(lineNo);
          const isEditing = editingLine?.lineNo === lineNo;
          const spans = tokenizedLines[idx] ?? [{ type: 'plain', text: lineText }];

          const rowClasses = [
            'code-line-row',
            isSelected ? 'selected-line' : '',
            isAdded ? 'diff-added-line' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div
              key={lineNo}
              className={rowClasses}
              data-line-number={lineNo}
              data-testid={`code-line-${lineNo}`}
              onClick={(e) => handleLineClick(lineNo, e)}
              onDoubleClick={() => setEditingLine({ lineNo, value: lineText })}
            >
              <span
                className={`code-gutter-diff${
                  isAdded ? ' added' : hasRemoved ? ' removed' : ''
                }`}
                aria-hidden="true"
              >
                {isAdded ? '+' : hasRemoved ? '-' : ''}
              </span>
              <span className="code-line-num">{lineNo}</span>
              <div className="code-line-content">
                {isEditing ? (
                  <input
                    type="text"
                    className="code-inline-line-input"
                    value={editingLine.value}
                    autoFocus
                    data-testid={`code-line-input-${lineNo}`}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setEditingLine((prev) =>
                        prev ? { ...prev, value: e.target.value } : null
                      )
                    }
                    onBlur={commitLineEdit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitLineEdit();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingLine(null);
                      }
                    }}
                  />
                ) : lineText.length === 0 ? (
                  <span>{'\u00A0'}</span>
                ) : (
                  spans.map((span, sIdx) => (
                    <span key={sIdx} className={`tok-${span.type}`}>
                      {span.text}
                    </span>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
