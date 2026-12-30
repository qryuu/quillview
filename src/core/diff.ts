import type { DiffHunk, DiffLine, DiffResult } from './types';

interface RawEditOp {
  kind: 'unchanged' | 'added' | 'removed';
  text: string;
}

const CONTEXT_LINES = 3;
const MYERS_MAX_MIDDLE_LINES = 8000;
const MYERS_MAX_D = 2500;

function splitNormalizedLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  return text.replace(/\r\n/g, '\n').split('\n');
}

function runMyersDiff(a: string[], b: string[]): RawEditOp[] | null {
  const n = a.length;
  const m = b.length;
  const maxD = Math.min(n + m, MYERS_MAX_D);
  const offset = maxD;
  let v = new Int32Array(2 * maxD + 1);
  v.fill(-1);
  v[offset + 1] = 0;

  const trace: Int32Array[] = [];
  let foundD = -1;

  for (let d = 0; d <= maxD; d++) {
    const snapshot = new Int32Array(2 * maxD + 1);
    snapshot.set(v);
    trace.push(snapshot);

    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;

      if (x >= n && y >= m) {
        foundD = d;
        break;
      }
    }

    if (foundD !== -1) {
      break;
    }
  }

  if (foundD === -1) {
    return null;
  }

  const ops: RawEditOp[] = [];
  let x = n;
  let y = m;

  for (let d = foundD; d > 0; d--) {
    const vPrev = trace[d];
    const k = x - y;
    let prevK: number;
    if (k === -d || (k !== d && vPrev[offset + k - 1] < vPrev[offset + k + 1])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }

    const prevX = vPrev[offset + prevK];
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      x -= 1;
      y -= 1;
      ops.push({ kind: 'unchanged', text: a[x] });
    }

    if (x === prevX) {
      y -= 1;
      ops.push({ kind: 'added', text: b[y] });
    } else {
      x -= 1;
      ops.push({ kind: 'removed', text: a[x] });
    }
  }

  while (x > 0 && y > 0) {
    x -= 1;
    y -= 1;
    ops.push({ kind: 'unchanged', text: a[x] });
  }
  while (x > 0) {
    x -= 1;
    ops.push({ kind: 'removed', text: a[x] });
  }
  while (y > 0) {
    y -= 1;
    ops.push({ kind: 'added', text: b[y] });
  }

  ops.reverse();
  return ops;
}

function runHashAnchoredDiff(a: string[], b: string[]): RawEditOp[] {
  // Identify unique lines present once in both arrays and preserve an increasing subsequence of anchors
  const countA = new Map<string, number>();
  const indexA = new Map<string, number>();
  for (let i = 0; i < a.length; i++) {
    const line = a[i];
    const c = (countA.get(line) ?? 0) + 1;
    countA.set(line, c);
    if (c === 1) {
      indexA.set(line, i);
    }
  }

  const countB = new Map<string, number>();
  const indexB = new Map<string, number>();
  for (let j = 0; j < b.length; j++) {
    const line = b[j];
    const c = (countB.get(line) ?? 0) + 1;
    countB.set(line, c);
    if (c === 1) {
      indexB.set(line, j);
    }
  }

  const candidates: Array<{ ai: number; bi: number }> = [];
  for (let j = 0; j < b.length; j++) {
    const line = b[j];
    if (countB.get(line) === 1 && countA.get(line) === 1) {
      const ai = indexA.get(line);
      if (ai !== undefined) {
        candidates.push({ ai, bi: j });
      }
    }
  }

  // Greedy monotonic anchor selection (or LIS on ai)
  const anchors: Array<{ ai: number; bi: number }> = [];
  if (candidates.length > 0) {
    // Patience-style LIS by ai since bi is already strictly increasing
    const tails: number[] = [];
    const prevIdx = new Int32Array(candidates.length).fill(-1);
    const tailCandIdx: number[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const val = candidates[i].ai;
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (tails[mid] < val) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      tails[lo] = val;
      tailCandIdx[lo] = i;
      if (lo > 0) {
        prevIdx[i] = tailCandIdx[lo - 1];
      }
    }

    let cur = tailCandIdx[tails.length - 1];
    while (cur !== -1) {
      anchors.push(candidates[cur]);
      cur = prevIdx[cur];
    }
    anchors.reverse();
  }

  const ops: RawEditOp[] = [];
  let prevA = 0;
  let prevB = 0;

  const emitGap = (endA: number, endB: number) => {
    const subA = a.slice(prevA, endA);
    const subB = b.slice(prevB, endB);
    if (subA.length === 0 && subB.length === 0) {
      return;
    }
    if (subA.length + subB.length <= 2000) {
      const myers = runMyersDiff(subA, subB);
      if (myers) {
        for (const op of myers) {
          ops.push(op);
        }
        return;
      }
    }
    for (const line of subA) {
      ops.push({ kind: 'removed', text: line });
    }
    for (const line of subB) {
      ops.push({ kind: 'added', text: line });
    }
  };

  for (const anchor of anchors) {
    emitGap(anchor.ai, anchor.bi);
    ops.push({ kind: 'unchanged', text: a[anchor.ai] });
    prevA = anchor.ai + 1;
    prevB = anchor.bi + 1;
  }

  emitGap(a.length, b.length);
  return ops;
}

function buildHunks(lines: DiffLine[]): DiffHunk[] {
  const changeIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].kind !== 'unchanged') {
      changeIndices.push(i);
    }
  }

  if (changeIndices.length === 0) {
    return [];
  }

  const ranges: Array<{ start: number; end: number }> = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - CONTEXT_LINES);
    const end = Math.min(lines.length - 1, idx + CONTEXT_LINES);
    const last = ranges[ranges.length - 1];
    if (last && start <= last.end + 1) {
      last.end = Math.max(last.end, end);
    } else {
      ranges.push({ start, end });
    }
  }

  const hunks: DiffHunk[] = [];
  for (const range of ranges) {
    const hunkLines = lines.slice(range.start, range.end + 1);
    let oldCount = 0;
    let newCount = 0;
    let oldStart = 0;
    let newStart = 0;

    for (const line of hunkLines) {
      if (line.kind === 'unchanged' || line.kind === 'removed') {
        if (oldStart === 0 && line.oldLineNo !== undefined) {
          oldStart = line.oldLineNo;
        }
        oldCount += 1;
      }
      if (line.kind === 'unchanged' || line.kind === 'added') {
        if (newStart === 0 && line.newLineNo !== undefined) {
          newStart = line.newLineNo;
        }
        newCount += 1;
      }
    }

    if (oldStart === 0) {
      // Pure insertion without old lines in hunk
      let prevOld = 0;
      for (let i = range.start - 1; i >= 0; i--) {
        if (lines[i].oldLineNo !== undefined) {
          prevOld = lines[i].oldLineNo!;
          break;
        }
      }
      oldStart = prevOld;
    }

    if (newStart === 0) {
      let prevNew = 0;
      for (let i = range.start - 1; i >= 0; i--) {
        if (lines[i].newLineNo !== undefined) {
          prevNew = lines[i].newLineNo!;
          break;
        }
      }
      newStart = prevNew;
    }

    hunks.push({
      oldStart,
      oldCount,
      newStart,
      newCount,
      lines: hunkLines,
    });
  }

  return hunks;
}

export function computeLineDiff(beforeText: string, afterText: string): DiffResult {
  const beforeLines = splitNormalizedLines(beforeText);
  const afterLines = splitNormalizedLines(afterText);

  let prefixLen = 0;
  const minLen = Math.min(beforeLines.length, afterLines.length);
  while (prefixLen < minLen && beforeLines[prefixLen] === afterLines[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    prefixLen + suffixLen < beforeLines.length &&
    prefixLen + suffixLen < afterLines.length &&
    beforeLines[beforeLines.length - 1 - suffixLen] ===
      afterLines[afterLines.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const oldMid = beforeLines.slice(prefixLen, beforeLines.length - suffixLen);
  const newMid = afterLines.slice(prefixLen, afterLines.length - suffixLen);

  let midOps: RawEditOp[];
  if (oldMid.length === 0 && newMid.length === 0) {
    midOps = [];
  } else if (oldMid.length + newMid.length <= MYERS_MAX_MIDDLE_LINES) {
    midOps = runMyersDiff(oldMid, newMid) ?? runHashAnchoredDiff(oldMid, newMid);
  } else {
    midOps = runHashAnchoredDiff(oldMid, newMid);
  }

  const lines: DiffLine[] = [];
  let oldLineNo = 1;
  let newLineNo = 1;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (let i = 0; i < prefixLen; i++) {
    lines.push({
      kind: 'unchanged',
      oldLineNo: oldLineNo++,
      newLineNo: newLineNo++,
      text: beforeLines[i],
    });
    unchanged += 1;
  }

  for (const op of midOps) {
    if (op.kind === 'unchanged') {
      lines.push({
        kind: 'unchanged',
        oldLineNo: oldLineNo++,
        newLineNo: newLineNo++,
        text: op.text,
      });
      unchanged += 1;
    } else if (op.kind === 'removed') {
      lines.push({
        kind: 'removed',
        oldLineNo: oldLineNo++,
        text: op.text,
      });
      removed += 1;
    } else {
      lines.push({
        kind: 'added',
        newLineNo: newLineNo++,
        text: op.text,
      });
      added += 1;
    }
  }

  const suffixStart = beforeLines.length - suffixLen;
  for (let i = suffixStart; i < beforeLines.length; i++) {
    lines.push({
      kind: 'unchanged',
      oldLineNo: oldLineNo++,
      newLineNo: newLineNo++,
      text: beforeLines[i],
    });
    unchanged += 1;
  }

  const hunks = buildHunks(lines);

  return {
    lines,
    hunks,
    stats: {
      added,
      removed,
      unchanged,
    },
  };
}
