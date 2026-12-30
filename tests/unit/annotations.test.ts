import { describe, expect, it } from 'vitest';
import {
  createAnnotation,
  generateStructuredPrompt,
} from '../../src/core/annotations';

describe('annotations engine', () => {
  it('creates annotations for line-range, md-paragraph, and csv-cell targets', () => {
    const lineAnn = createAnnotation({
      filePath: '/ws/sample_code.ts',
      relativePath: 'sample_code.ts',
      target: { kind: 'line-range', startLine: 10, endLine: 14, snippet: 'for (const x of y)' },
      severity: 'refactor',
      body: 'Extract helper function',
      author: 'user',
    });
    expect(lineAnn.id).toBeTruthy();
    expect(lineAnn.status).toBe('open');
    expect(new Date(lineAnn.createdAt).toISOString()).toBe(lineAnn.createdAt);

    const mdAnn = createAnnotation({
      filePath: '/ws/showcase.md',
      relativePath: 'showcase.md',
      target: { kind: 'md-paragraph', paragraphIndex: 2 },
      severity: 'question',
      body: 'Clarify equation variables',
      author: 'mcp',
    });
    expect(mdAnn.target.kind).toBe('md-paragraph');

    const csvAnn = createAnnotation({
      filePath: '/ws/transactions_10k.csv',
      relativePath: 'transactions_10k.csv',
      target: { kind: 'csv-cell', row: 9998, col: 4, columnName: 'amount' },
      severity: 'fix',
      body: 'Verify amount currency',
      author: 'user',
    });
    expect(csvAnn.target.kind).toBe('csv-cell');
  });

  it('generates structured prompts in Markdown and JSON excluding resolved items', () => {
    const openAnn = createAnnotation({
      filePath: '/ws/sample_code.ts',
      relativePath: 'sample_code.ts',
      target: { kind: 'line-range', startLine: 5, endLine: 5, snippet: 'const x = 1;' },
      severity: 'fix',
      body: 'Rename x to itemCount',
      author: 'user',
    });
    const resolvedAnn = {
      ...createAnnotation({
        filePath: '/ws/sample_code.ts',
        relativePath: 'sample_code.ts',
        target: { kind: 'line-range', startLine: 1, endLine: 1 },
        severity: 'note',
        body: 'Already handled',
        author: 'user',
      }),
      status: 'resolved' as const,
    };

    const mdPrompt = generateStructuredPrompt({
      annotations: [openAnn, resolvedAnn],
      activeTab: {
        relativePath: 'sample_code.ts',
        kind: 'code',
        encoding: 'utf-8',
        content: 'const x = 1;',
        selection: { type: 'lines', startLine: 5, endLine: 5, selectedText: 'const x = 1;' },
      },
      workspaceRoot: '/ws',
      format: 'markdown',
    });

    expect(mdPrompt).toContain('# QuillView Review Instructions');
    expect(mdPrompt).toContain('Open Annotations**: 1 (Resolved: 1)');
    expect(mdPrompt).toContain('**[FIX]** Line 5');
    expect(mdPrompt).toContain('Rename x to itemCount');
    expect(mdPrompt).not.toContain('Already handled');

    const jsonPrompt = generateStructuredPrompt({
      annotations: [openAnn, resolvedAnn],
      format: 'json',
    });
    const parsed = JSON.parse(jsonPrompt);
    expect(parsed.openCount).toBe(1);
    expect(parsed.resolvedCount).toBe(1);
    expect(parsed.annotations).toHaveLength(1);
    expect(parsed.annotations[0].body).toBe('Rename x to itemCount');
  });
});
