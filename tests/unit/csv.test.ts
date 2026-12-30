import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeVirtualWindow,
  parseCsv,
  queryCsvRows,
  serializeCsv,
  updateCsvCell,
} from '../../src/core/csv';

const SAMPLES_DIR = path.resolve(process.cwd(), 'samples');

describe('csv engine', () => {
  it('parses RFC 4180 quoted commas, escaped quotes, multiline fields, and ragged rows', () => {
    const raw =
      '\uFEFFid,name,notes\r\n' +
      '1,"Tanaka, Taro","Line 1\n""Quoted"" Line 2"\r\n' +
      '2,Sato\r\n' +
      '3,Suzuki,ok,extra\r\n';

    const table = parseCsv(raw);
    expect(table.headers).toEqual(['id', 'name', 'notes', '']);
    expect(table.rows).toHaveLength(3);
    expect(table.rows[0]).toEqual({
      index: 0,
      cells: ['1', 'Tanaka, Taro', 'Line 1\n"Quoted" Line 2', ''],
    });
    expect(table.rows[1].cells).toEqual(['2', 'Sato', '', '']);
    expect(table.rows[2].cells).toEqual(['3', 'Suzuki', 'ok', 'extra']);

    const serialized = serializeCsv(table, ',', 'LF');
    const reparsed = parseCsv(serialized);
    expect(reparsed).toEqual(table);
  });

  it('parses samples/users_utf8.csv with multiline Japanese/English fields', () => {
    const raw = fs.readFileSync(path.join(SAMPLES_DIR, 'users_utf8.csv'), 'utf-8');
    const table = parseCsv(raw);
    expect(table.headers).toEqual([
      'id',
      'name',
      'department',
      'role',
      'email',
      'location',
      'bio',
    ]);
    expect(table.rows.length).toBeGreaterThanOrEqual(25);
    expect(table.rows[0].cells[1]).toBe('田中 太郎');
    expect(table.rows[0].cells[6]).toContain('\n');
  });

  it('handles 10,000-row dataset: numeric sort, filters, search, and index-preserving cell edit', () => {
    const raw = fs.readFileSync(path.join(SAMPLES_DIR, 'transactions_10k.csv'), 'utf-8');
    const table = parseCsv(raw);
    expect(table.headers).toEqual([
      'id',
      'date',
      'region',
      'category',
      'amount',
      'status',
      'notes',
    ]);
    expect(table.rows).toHaveLength(10000);
    expect(table.rows[9998].index).toBe(9998);
    expect(table.rows[9998].cells[6]).toContain('ROW_9999_TARGET');

    // Numeric ascending sort on `amount` (column 4)
    const sortedAsc = queryCsvRows(table, {
      sort: { col: 4, direction: 'asc' },
    });
    expect(sortedAsc.totalFiltered).toBe(10000);
    const firstAmount = Number(table.rows[sortedAsc.visibleIndices[0]].cells[4]);
    const secondAmount = Number(table.rows[sortedAsc.visibleIndices[1]].cells[4]);
    const lastAmount = Number(table.rows[sortedAsc.visibleIndices[9999]].cells[4]);
    expect(firstAmount).toBeLessThanOrEqual(secondAmount);
    expect(secondAmount).toBeLessThanOrEqual(lastAmount);

    // Search for ROW_9999_TARGET under active sort + filter
    const filteredAndSearched = queryCsvRows(table, {
      columnFilters: { 2: 'Fukuoka' },
      sort: { col: 4, direction: 'desc' },
      search: 'ROW_9999_TARGET',
    });
    expect(filteredAndSearched.searchMatches).toHaveLength(1);
    const match = filteredAndSearched.searchMatches[0];
    expect(match.rowIndex).toBe(9998);
    expect(match.col).toBe(6);
    expect(filteredAndSearched.visibleIndices[match.visiblePos]).toBe(9998);

    // Edit cell using original CsvRow.index (9998) regardless of visible position
    const updated = updateCsvCell(table, match.rowIndex, 5, 'completed');
    expect(updated.rows[9998].index).toBe(9998);
    expect(updated.rows[9998].cells[5]).toBe('completed');
    expect(table.rows[9998].cells[5]).toBe('cancelled'); // immutable update
  });

  it('computes virtual scroll windows accurately', () => {
    const win = computeVirtualWindow({
      totalRows: 10000,
      scrollTop: 3000,
      viewportHeight: 300,
      rowHeight: 30,
      overscan: 5,
    });
    expect(win.totalHeight).toBe(300000);
    expect(win.startRow).toBe(95); // floor(3000/30) - 5
    expect(win.endRow).toBe(115); // 100 + 10 + 5
    expect(win.offsetY).toBe(95 * 30);

    expect(
      computeVirtualWindow({
        totalRows: 0,
        scrollTop: 100,
        viewportHeight: 300,
        rowHeight: 30,
      }),
    ).toEqual({
      startRow: 0,
      endRow: 0,
      offsetY: 0,
      totalHeight: 0,
    });
  });
});
