/**
 * Sample TypeScript module for QuillView syntax highlighting,
 * line selection, diff comparison, and inline review showcase.
 */

export type DocumentKind = 'markdown' | 'csv' | 'code';

export interface WorkspaceMetric {
  relativePath: string;
  kind: DocumentKind;
  lineCount: number;
  byteSize: number;
  hasPendingComments: boolean;
}

export interface SummaryReport {
  totalFiles: number;
  totalLines: number;
  largestFile: string | null;
  generatedAt: string;
}

const DEFAULT_MAX_LINES = 10_000;

/**
 * Computes an aggregate workspace report from file metrics.
 */
export async function buildSummaryReport(
  metrics: WorkspaceMetric[],
  maxLineThreshold = DEFAULT_MAX_LINES,
): Promise<SummaryReport> {
  if (metrics.length === 0) {
    return {
      totalFiles: 0,
      totalLines: 0,
      largestFile: null,
      generatedAt: new Date().toISOString(),
    };
  }

  let totalLines = 0;
  let largest: WorkspaceMetric | null = null;

  for (const item of metrics) {
    // Clamp per-file contribution when estimating batch cost
    const boundedLines = Math.min(item.lineCount, maxLineThreshold);
    totalLines += boundedLines;

    if (!largest || item.lineCount > largest.lineCount) {
      largest = item;
    }
  }

  return {
    totalFiles: metrics.length,
    totalLines,
    largestFile: largest ? largest.relativePath : null,
    generatedAt: new Date().toISOString(),
  };
}

export function formatMetricBadge(metric: WorkspaceMetric): string {
  const flag = metric.hasPendingComments ? ' [REVIEW]' : '';
  return `${metric.relativePath} (${metric.kind}, ${metric.lineCount} lines)${flag}`;
}
