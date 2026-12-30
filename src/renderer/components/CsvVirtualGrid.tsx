import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  computeVirtualWindow,
  parseCsv,
  queryCsvRows,
  serializeCsv,
  updateCsvCell,
} from '../../core/csv';
import type { SelectionState, TabState } from '../../core/types';
import { useI18n } from '../i18n/I18nContext';

interface CsvVirtualGridProps {
  tab: TabState;
  onChangeContent: (content: string) => void;
  onSelectCell: (selection: SelectionState) => void;
}

const ROW_HEIGHT = 30;
const OVERSCAN = 12;

export const CsvVirtualGrid: React.FC<CsvVirtualGridProps> = ({
  tab,
  onChangeContent,
  onSelectCell,
}) => {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);

  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(480);
  const [headerHeight, setHeaderHeight] = useState(64);

  const [globalFilter, setGlobalFilter] = useState('');
  const [columnFilters, setColumnFilters] = useState<Record<number, string>>({});
  const [sort, setSort] = useState<{ col: number; direction: 'asc' | 'desc' } | null>(
    null
  );
  const [search, setSearch] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const [editingCell, setEditingCell] = useState<{
    rowIndex: number;
    colIndex: number;
    value: string;
  } | null>(null);

  const lastLocalSelectedRef = useRef<string | null>(null);

  // Reset filters/sort when switching to a different file tab
  useEffect(() => {
    setGlobalFilter('');
    setColumnFilters({});
    setSort(null);
    setSearch('');
    setActiveMatchIdx(0);
    setEditingCell(null);
    setScrollTop(0);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [tab.id]);

  // Measure scroll viewport and sticky header height
  useEffect(() => {
    const scrollEl = scrollRef.current;
    const hdrEl = headerRef.current;
    if (!scrollEl) return;

    const updateSizes = () => {
      if (scrollEl.clientHeight > 0) {
        setViewportHeight(scrollEl.clientHeight);
      }
      if (hdrEl && hdrEl.offsetHeight > 0) {
        setHeaderHeight(hdrEl.offsetHeight);
      }
    };

    updateSizes();
    const ro = new ResizeObserver(updateSizes);
    ro.observe(scrollEl);
    if (hdrEl) ro.observe(hdrEl);
    return () => ro.disconnect();
  }, []);

  const table = useMemo(() => parseCsv(tab.content), [tab.content]);

  const queryResult = useMemo(
    () =>
      queryCsvRows(table, {
        globalFilter,
        columnFilters,
        sort,
        search,
      }),
    [table, globalFilter, columnFilters, sort, search]
  );

  const bodyViewportHeight = Math.max(120, viewportHeight - headerHeight);

  const virtualWindow = useMemo(
    () =>
      computeVirtualWindow({
        totalRows: queryResult.visibleIndices.length,
        scrollTop,
        viewportHeight: bodyViewportHeight,
        rowHeight: ROW_HEIGHT,
        overscan: OVERSCAN,
      }),
    [queryResult.visibleIndices.length, scrollTop, bodyViewportHeight]
  );

  const scrollToVisiblePos = useCallback(
    (visiblePos: number) => {
      const el = scrollRef.current;
      if (!el || visiblePos < 0) return;
      const centerOffset = Math.max(0, Math.floor((bodyViewportHeight - ROW_HEIGHT) / 2));
      const nextScrollTop = Math.max(0, visiblePos * ROW_HEIGHT - centerOffset);
      el.scrollTop = nextScrollTop;
      setScrollTop(nextScrollTop);
    },
    [bodyViewportHeight]
  );

  const searchMatchesRef = useRef(queryResult.searchMatches);
  searchMatchesRef.current = queryResult.searchMatches;
  const scrollToVisiblePosRef = useRef(scrollToVisiblePos);
  scrollToVisiblePosRef.current = scrollToVisiblePos;

  // Auto-scroll to first search match only when search term itself changes
  useEffect(() => {
    const matches = searchMatchesRef.current;
    if (!search.trim() || matches.length === 0) {
      setActiveMatchIdx(0);
      return;
    }
    setActiveMatchIdx(0);
    scrollToVisiblePosRef.current(matches[0].visiblePos);
  }, [search]);

  // Clamp activeMatchIdx if match count shrinks (e.g. after edit/filter) without jumping scroll
  useEffect(() => {
    setActiveMatchIdx((curr) => {
      const len = queryResult.searchMatches.length;
      if (len === 0) return 0;
      return Math.min(curr, len - 1);
    });
  }, [queryResult.searchMatches.length]);

  // Respond to external MCP selection changes (csvRow/csvCol) by scrolling row into view
  useEffect(() => {
    if (tab.selection.type !== 'cell' || tab.selection.csvRow === undefined) return;
    const key = `${tab.selection.csvRow}:${tab.selection.csvCol ?? 0}`;
    if (lastLocalSelectedRef.current === key) {
      return;
    }
    const visiblePos = queryResult.visibleIndices.indexOf(tab.selection.csvRow);
    if (visiblePos !== -1) {
      scrollToVisiblePos(visiblePos);
    }
  }, [tab.selection, queryResult.visibleIndices, scrollToVisiblePos]);

  const handleSortClick = (colIdx: number) => {
    setSort((prev) => {
      if (!prev || prev.col !== colIdx) {
        return { col: colIdx, direction: 'asc' };
      }
      if (prev.direction === 'asc') {
        return { col: colIdx, direction: 'desc' };
      }
      return null;
    });
  };

  const handlePrevMatch = () => {
    const matches = queryResult.searchMatches;
    if (matches.length === 0) return;
    const nextIdx = (activeMatchIdx - 1 + matches.length) % matches.length;
    setActiveMatchIdx(nextIdx);
    scrollToVisiblePos(matches[nextIdx].visiblePos);
  };

  const handleNextMatch = () => {
    const matches = queryResult.searchMatches;
    if (matches.length === 0) return;
    const nextIdx = (activeMatchIdx + 1) % matches.length;
    setActiveMatchIdx(nextIdx);
    scrollToVisiblePos(matches[nextIdx].visiblePos);
  };

  const commitInlineEdit = () => {
    if (!editingCell) return;
    const { rowIndex, colIndex, value } = editingCell;
    const row = table.rows[rowIndex];
    const currentValue = row?.cells[colIndex] ?? '';
    setEditingCell(null);
    if (value !== currentValue) {
      const updated = updateCsvCell(table, rowIndex, colIndex, value);
      const serialized = serializeCsv(updated, ',', tab.lineEnding);
      onChangeContent(serialized);
    }
  };

  const activeMatch =
    queryResult.searchMatches.length > 0
      ? queryResult.searchMatches[activeMatchIdx % queryResult.searchMatches.length]
      : null;

  const matchSet = useMemo(() => {
    const set = new Set<string>();
    for (const m of queryResult.searchMatches) {
      set.add(`${m.rowIndex}:${m.col}`);
    }
    return set;
  }, [queryResult.searchMatches]);

  const visibleSlice = queryResult.visibleIndices.slice(
    virtualWindow.startRow,
    virtualWindow.endRow
  );

  return (
    <div className="csv-pane" data-testid="csv-virtual-grid">
      <div className="csv-controls">
        <input
          type="search"
          className="csv-input"
          placeholder={t('csv.globalFilterPlaceholder')}
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          aria-label={t('csv.globalFilterAria')}
          data-testid="csv-global-filter"
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <input
            type="search"
            className="csv-input"
            placeholder={t('csv.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t('csv.searchAria')}
            data-testid="csv-search-input"
          />
          <button
            type="button"
            className="btn btn-icon"
            onClick={handlePrevMatch}
            disabled={queryResult.searchMatches.length === 0}
            aria-label={t('csv.searchPrevAria')}
            data-testid="csv-search-prev"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="btn btn-icon"
            onClick={handleNextMatch}
            disabled={queryResult.searchMatches.length === 0}
            aria-label={t('csv.searchNextAria')}
            data-testid="csv-search-next"
          >
            <ChevronRight size={14} />
          </button>
          <span
            style={{ fontSize: '11.5px', color: 'var(--text-secondary)', minWidth: '54px' }}
            data-testid="csv-search-counter"
          >
            {queryResult.searchMatches.length > 0
              ? `${(activeMatchIdx % queryResult.searchMatches.length) + 1} / ${queryResult.searchMatches.length}`
              : '0 / 0'}
          </span>
        </div>

        <span className="csv-meta" data-testid="csv-row-count">
          {t('csv.rowCount', {
            filtered: queryResult.totalFiltered.toLocaleString(),
            total: table.rows.length.toLocaleString(),
          })}
        </span>
      </div>

      <div
        ref={scrollRef}
        className="csv-scroll-container"
        role="grid"
        aria-rowcount={queryResult.visibleIndices.length + 1}
        aria-colcount={table.headers.length + 1}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        data-testid="csv-scroll-container"
      >
        <div ref={headerRef} className="csv-header-sticky">
          <div className="csv-header-row" role="row">
            <div className="csv-row-num-col" role="columnheader">
              #
            </div>
            {table.headers.map((header, colIdx) => {
              const ariaSort: 'ascending' | 'descending' | 'none' =
                sort?.col === colIdx
                  ? sort.direction === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none';
              return (
                <div
                  key={colIdx}
                  className="csv-col-cell"
                  role="columnheader"
                  aria-sort={ariaSort}
                  data-testid={`csv-header-${colIdx}`}
                >
                  <button
                    type="button"
                    className="csv-header-btn"
                    onClick={() => handleSortClick(colIdx)}
                    aria-description={t('csv.sortableDesc')}
                    data-testid={`csv-sort-btn-${colIdx}`}
                  >
                    <span className="csv-header-title" title={header}>
                      {header || t('csv.columnFallback', { index: colIdx })}
                    </span>
                    <span aria-hidden="true" style={{ flexShrink: 0, display: 'inline-flex' }}>
                      {ariaSort === 'ascending' ? (
                        <ArrowUp size={12} />
                      ) : ariaSort === 'descending' ? (
                        <ArrowDown size={12} />
                      ) : (
                        <ArrowUpDown size={12} opacity={0.45} />
                      )}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          <div className="csv-filter-row" role="row">
            <div className="csv-row-num-col" aria-hidden="true" />
            {table.headers.map((header, colIdx) => (
              <div key={colIdx} className="csv-col-cell">
                <input
                  type="text"
                  className="csv-filter-input"
                  placeholder={t('csv.colFilterPlaceholder')}
                  value={columnFilters[colIdx] ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setColumnFilters((prev) => ({ ...prev, [colIdx]: val }));
                  }}
                  aria-label={t('csv.colFilterAria', { column: header || colIdx })}
                  data-testid={`csv-col-filter-${colIdx}`}
                />
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            height: `${virtualWindow.totalHeight}px`,
            position: 'relative',
            width: 'max-content',
            minWidth: '100%',
          }}
          data-testid="csv-virtual-body"
        >
          <div
            style={{
              transform: `translateY(${virtualWindow.offsetY}px)`,
            }}
          >
            {visibleSlice.map((rowIndex, idxOffset) => {
              const row = table.rows[rowIndex];
              if (!row) return null;
              const visiblePos = virtualWindow.startRow + idxOffset;

              return (
                <div
                  key={row.index}
                  className="csv-data-row"
                  role="row"
                  aria-rowindex={visiblePos + 2}
                  data-testid={`csv-row-${row.index}`}
                  data-row-index={row.index}
                >
                  <div className="csv-row-num-col" role="rowheader">
                    {row.index + 1}
                  </div>
                  {table.headers.map((header, colIdx) => {
                    const cellVal = row.cells[colIdx] ?? '';
                    const isEditing =
                      editingCell?.rowIndex === row.index &&
                      editingCell?.colIndex === colIdx;
                    const isSelected =
                      tab.selection.type === 'cell' &&
                      tab.selection.csvRow === row.index &&
                      tab.selection.csvCol === colIdx;
                    const isActiveMatch =
                      activeMatch?.rowIndex === row.index &&
                      activeMatch?.col === colIdx;
                    const isMatch = matchSet.has(`${row.index}:${colIdx}`);

                    const cellClasses = [
                      'csv-col-cell',
                      isSelected ? 'selected-cell' : '',
                      isActiveMatch ? 'active-match-cell' : isMatch ? 'match-cell' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <div
                        key={colIdx}
                        className={cellClasses}
                        role="gridcell"
                        tabIndex={0}
                        data-testid={`csv-cell-${row.index}-${colIdx}`}
                        onClick={() => {
                          lastLocalSelectedRef.current = `${row.index}:${colIdx}`;
                          onSelectCell({
                            type: 'cell',
                            csvRow: row.index,
                            csvCol: colIdx,
                            csvColumnName: header || `Column ${colIdx}`,
                            selectedText: cellVal,
                          });
                        }}
                        onDoubleClick={() => {
                          setEditingCell({
                            rowIndex: row.index,
                            colIndex: colIdx,
                            value: cellVal,
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !isEditing) {
                            e.preventDefault();
                            setEditingCell({
                              rowIndex: row.index,
                              colIndex: colIdx,
                              value: cellVal,
                            });
                          }
                        }}
                      >
                        {isEditing ? (
                          <input
                            type="text"
                            className="csv-inline-editor"
                            value={editingCell.value}
                            autoFocus
                            data-testid="csv-cell-editor"
                            onChange={(e) =>
                              setEditingCell((prev) =>
                                prev ? { ...prev, value: e.target.value } : null
                              )
                            }
                            onBlur={commitInlineEdit}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitInlineEdit();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setEditingCell(null);
                              }
                            }}
                          />
                        ) : (
                          <div className="csv-cell-inner" title={cellVal}>
                            {cellVal}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
