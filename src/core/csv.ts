import type {
  CsvQuery,
  CsvQueryResult,
  CsvRow,
  CsvSearchMatch,
  CsvTable,
  LineEnding,
} from './types';

export function parseCsv(text: string, delimiter = ','): CsvTable {
  if (delimiter.length !== 1) {
    throw new Error('CSV delimiter must be a single character');
  }

  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (input.length === 0) {
    return { headers: [], rows: [] };
  }

  const records: string[][] = [];
  let currentRow: string[] = [];
  let fieldChars: string[] = [];
  let inQuotes = false;
  let atFieldStart = true;

  const len = input.length;
  for (let i = 0; i < len; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && input[i + 1] === '"') {
          fieldChars.push('"');
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        fieldChars.push(ch);
      }
      continue;
    }

    if (atFieldStart && ch === '"') {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }

    if (ch === delimiter) {
      currentRow.push(fieldChars.join(''));
      fieldChars = [];
      atFieldStart = true;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < len && input[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(fieldChars.join(''));
      records.push(currentRow);
      currentRow = [];
      fieldChars = [];
      atFieldStart = true;
      continue;
    }

    atFieldStart = false;
    fieldChars.push(ch);
  }

  // Flush final field/record unless we're cleanly at the start of an empty trailing line after a newline
  const endedAtNewline =
    currentRow.length === 0 &&
    fieldChars.length === 0 &&
    atFieldStart &&
    records.length > 0;

  if (!endedAtNewline) {
    currentRow.push(fieldChars.join(''));
    records.push(currentRow);
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  let maxCols = 0;
  for (let r = 0; r < records.length; r++) {
    if (records[r].length > maxCols) {
      maxCols = records[r].length;
    }
  }

  const rawHeaders = records[0];
  const headers: string[] = new Array(maxCols);
  for (let c = 0; c < maxCols; c++) {
    headers[c] = c < rawHeaders.length ? rawHeaders[c] : '';
  }

  const rows: CsvRow[] = new Array(records.length - 1);
  for (let r = 1; r < records.length; r++) {
    const src = records[r];
    const cells: string[] = new Array(maxCols);
    for (let c = 0; c < maxCols; c++) {
      cells[c] = c < src.length ? src[c] : '';
    }
    rows[r - 1] = {
      index: r - 1,
      cells,
    };
  }

  return { headers, rows };
}

function escapeCsvCell(value: string, delimiter: string): string {
  if (
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function serializeCsv(
  table: CsvTable,
  delimiter = ',',
  lineEnding: LineEnding = 'LF',
): string {
  if (table.headers.length === 0 && table.rows.length === 0) {
    return '';
  }

  const eol = lineEnding === 'CRLF' ? '\r\n' : '\n';
  const lines: string[] = new Array(1 + table.rows.length);

  lines[0] = table.headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter);
  for (let i = 0; i < table.rows.length; i++) {
    lines[i + 1] = table.rows[i].cells
      .map((cell) => escapeCsvCell(cell, delimiter))
      .join(delimiter);
  }

  return lines.join(eol);
}

interface SortEntry {
  row: CsvRow;
  isNumeric: boolean;
  numVal: number;
  lowerVal: string;
  rawVal: string;
}

export function queryCsvRows(table: CsvTable, query: CsvQuery): CsvQueryResult {
  const globalFilter = query.globalFilter ? query.globalFilter.trim().toLowerCase() : '';
  const activeColFilters: Array<[number, string]> = [];

  if (query.columnFilters) {
    for (const [colKey, rawVal] of Object.entries(query.columnFilters)) {
      const trimmed = rawVal.trim().toLowerCase();
      if (trimmed.length > 0) {
        const colIdx = Number(colKey);
        if (Number.isInteger(colIdx) && colIdx >= 0) {
          activeColFilters.push([colIdx, trimmed]);
        }
      }
    }
  }

  const hasGlobal = globalFilter.length > 0;
  const hasColFilters = activeColFilters.length > 0;
  let filteredRows: CsvRow[];

  if (!hasGlobal && !hasColFilters) {
    filteredRows = table.rows.slice();
  } else {
    filteredRows = [];
    for (let i = 0; i < table.rows.length; i++) {
      const row = table.rows[i];
      const cells = row.cells;

      if (hasColFilters) {
        let colOk = true;
        for (let f = 0; f < activeColFilters.length; f++) {
          const [colIdx, needle] = activeColFilters[f];
          const cellVal = colIdx < cells.length ? cells[colIdx] : '';
          if (!cellVal.toLowerCase().includes(needle)) {
            colOk = false;
            break;
          }
        }
        if (!colOk) {
          continue;
        }
      }

      if (hasGlobal) {
        let globalOk = false;
        for (let c = 0; c < cells.length; c++) {
          if (cells[c].toLowerCase().includes(globalFilter)) {
            globalOk = true;
            break;
          }
        }
        if (!globalOk) {
          continue;
        }
      }

      filteredRows.push(row);
    }
  }

  if (query.sort) {
    const { col, direction } = query.sort;
    const mult = direction === 'asc' ? 1 : -1;
    const entries: SortEntry[] = new Array(filteredRows.length);

    for (let i = 0; i < filteredRows.length; i++) {
      const row = filteredRows[i];
      const rawVal = col >= 0 && col < row.cells.length ? row.cells[col] : '';
      const trimmed = rawVal.trim();
      let isNumeric = false;
      let numVal = 0;
      if (trimmed.length > 0) {
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) {
          isNumeric = true;
          numVal = parsed;
        }
      }
      entries[i] = {
        row,
        isNumeric,
        numVal,
        lowerVal: rawVal.toLowerCase(),
        rawVal,
      };
    }

    entries.sort((a, b) => {
      if (a.isNumeric && b.isNumeric) {
        if (a.numVal !== b.numVal) {
          return (a.numVal - b.numVal) * mult;
        }
      } else if (a.isNumeric !== b.isNumeric) {
        // Numbers sort before non-numeric strings in ascending order
        return (a.isNumeric ? -1 : 1) * mult;
      } else {
        if (a.lowerVal !== b.lowerVal) {
          return (a.lowerVal < b.lowerVal ? -1 : 1) * mult;
        }
        if (a.rawVal !== b.rawVal) {
          return (a.rawVal < b.rawVal ? -1 : 1) * mult;
        }
      }
      return a.row.index - b.row.index;
    });

    for (let i = 0; i < entries.length; i++) {
      filteredRows[i] = entries[i].row;
    }
  }

  const visibleIndices: number[] = new Array(filteredRows.length);
  for (let i = 0; i < filteredRows.length; i++) {
    visibleIndices[i] = filteredRows[i].index;
  }

  const searchMatches: CsvSearchMatch[] = [];
  const searchNeedle = query.search ? query.search.toLowerCase() : '';
  if (searchNeedle.length > 0) {
    for (let visiblePos = 0; visiblePos < filteredRows.length; visiblePos++) {
      const row = filteredRows[visiblePos];
      const cells = row.cells;
      for (let col = 0; col < cells.length; col++) {
        if (cells[col].toLowerCase().includes(searchNeedle)) {
          searchMatches.push({
            visiblePos,
            rowIndex: row.index,
            col,
          });
        }
      }
    }
  }

  return {
    visibleIndices,
    searchMatches,
    totalFiltered: visibleIndices.length,
  };
}

export function updateCsvCell(
  table: CsvTable,
  rowIndex: number,
  colIndex: number,
  value: string,
): CsvTable {
  if (colIndex < 0) {
    return table;
  }

  let targetPos = -1;
  if (rowIndex >= 0 && rowIndex < table.rows.length && table.rows[rowIndex].index === rowIndex) {
    targetPos = rowIndex;
  } else {
    for (let i = 0; i < table.rows.length; i++) {
      if (table.rows[i].index === rowIndex) {
        targetPos = i;
        break;
      }
    }
  }

  if (targetPos === -1) {
    return table;
  }

  const targetRow = table.rows[targetPos];
  const nextCells = targetRow.cells.slice();
  while (nextCells.length <= colIndex) {
    nextCells.push('');
  }
  nextCells[colIndex] = value;

  let nextHeaders = table.headers;
  if (colIndex >= table.headers.length) {
    nextHeaders = table.headers.slice();
    while (nextHeaders.length <= colIndex) {
      nextHeaders.push('');
    }
  }

  const nextRows = table.rows.slice();
  nextRows[targetPos] = {
    index: targetRow.index,
    cells: nextCells,
  };

  return {
    headers: nextHeaders,
    rows: nextRows,
  };
}

export function computeVirtualWindow(params: {
  totalRows: number;
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
  overscan?: number;
}): { startRow: number; endRow: number; offsetY: number; totalHeight: number } {
  const { totalRows, scrollTop, viewportHeight, rowHeight, overscan = 10 } = params;

  if (totalRows <= 0 || rowHeight <= 0) {
    return {
      startRow: 0,
      endRow: 0,
      offsetY: 0,
      totalHeight: 0,
    };
  }

  const totalHeight = totalRows * rowHeight;
  const clampedScrollTop = Math.max(0, Math.min(scrollTop, totalHeight));
  const firstVisible = Math.floor(clampedScrollTop / rowHeight);
  const visibleCount = Math.ceil(Math.max(0, viewportHeight) / rowHeight);

  const startRow = Math.max(0, firstVisible - overscan);
  const endRow = Math.min(totalRows, firstVisible + visibleCount + overscan);
  const offsetY = startRow * rowHeight;

  return {
    startRow,
    endRow,
    offsetY,
    totalHeight,
  };
}
