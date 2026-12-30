import { describe, expect, it } from 'vitest';
import { computeLineDiff } from '../../src/core/diff';

describe('diff engine', () => {
  it('returns zero changes for identical content or CRLF-only differences', () => {
    const a = 'alpha\r\nbeta\r\ngamma';
    const b = 'alpha\nbeta\ngamma';
    const res = computeLineDiff(a, b);
    expect(res.stats).toEqual({ added: 0, removed: 0, unchanged: 3 });
    expect(res.hunks).toEqual([]);
  });

  it('computes added, removed, unchanged lines and hunks accurately', () => {
    const before = ['1', '2', '3', '4', '5', '6', '7', '8'].join('\n');
    const after = ['1', '2', '3-mod', '4', '5', '6', '7', '8', '9'].join('\n');

    const res = computeLineDiff(before, after);
    expect(res.stats.added).toBe(2); // '3-mod' and '9'
    expect(res.stats.removed).toBe(1); // '3'
    expect(res.stats.unchanged).toBe(7);
    expect(res.hunks.length).toBeGreaterThanOrEqual(1);

    const addedTexts = res.lines.filter((l) => l.kind === 'added').map((l) => l.text);
    const removedTexts = res.lines.filter((l) => l.kind === 'removed').map((l) => l.text);
    expect(addedTexts).toEqual(['3-mod', '9']);
    expect(removedTexts).toEqual(['3']);
  });

  it('handles >8000-line fallback cleanly without losing localized diffs', () => {
    const beforeLines = Array.from({ length: 8500 }, (_, i) => `unique_line_${i}`);
    const afterLines = beforeLines.slice();
    afterLines[10] = 'unique_line_10_edited';
    afterLines.splice(8400, 0, 'inserted_near_end');

    const res = computeLineDiff(beforeLines.join('\n'), afterLines.join('\n'));
    expect(res.stats.removed).toBe(1);
    expect(res.stats.added).toBe(2);
    expect(res.stats.unchanged).toBe(8499);
    expect(res.hunks).toHaveLength(2);
  });
});
