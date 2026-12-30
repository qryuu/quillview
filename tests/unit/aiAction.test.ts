import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeAiAction } from '../../src/core/aiAction';
import { createAnnotation } from '../../src/core/annotations';
import type { AiActionRequest, AppSettings } from '../../src/core/types';

const MOCK_SETTINGS: AppSettings = {
  theme: 'dark',
  aiProvider: 'mock',
  aiModel: 'mock-companion',
  aiBaseUrl: '',
  aiApiKey: '',
  mcpPort: 39420,
};

function makeCodeReq(action: AiActionRequest['action']): AiActionRequest {
  return {
    action,
    tab: {
      filePath: '/ws/sample_code.ts',
      relativePath: 'sample_code.ts',
      kind: 'code',
      language: 'typescript',
      content: 'export const a = 1;  \nexport const b = 2;\n',
      selection: { type: 'lines', startLine: 1, endLine: 1 },
    },
    annotations: [
      createAnnotation({
        filePath: '/ws/sample_code.ts',
        relativePath: 'sample_code.ts',
        target: { kind: 'line-range', startLine: 2, endLine: 2 },
        severity: 'refactor',
        body: 'Document constant b',
        author: 'user',
      }),
    ],
  };
}

describe('aiAction service', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('executes mock explain and review actions without proposing edits', async () => {
    const explain = await executeAiAction(makeCodeReq('explain'), MOCK_SETTINGS);
    expect(explain.ok).toBe(true);
    expect(explain.provider).toBe('mock');
    expect(explain.summary).toContain('sample_code.ts');
    expect(explain.proposedContent).toBeUndefined();

    const review = await executeAiAction(makeCodeReq('review'), MOCK_SETTINGS);
    expect(review.ok).toBe(true);
    expect(review.summary).toContain('trailing whitespace');
    expect(review.proposedContent).toBeUndefined();
  });

  it('executes mock improve and fix-annotations actions with proposedContent and diff', async () => {
    const improved = await executeAiAction(makeCodeReq('improve'), MOCK_SETTINGS);
    expect(improved.ok).toBe(true);
    expect(improved.proposedContent).toBeDefined();
    expect(improved.diff).toBeDefined();
    expect(improved.diff!.stats.added + improved.diff!.stats.removed).toBeGreaterThan(0);

    const fixed = await executeAiAction(makeCodeReq('fix-annotations'), MOCK_SETTINGS);
    expect(fixed.ok).toBe(true);
    expect(fixed.proposedContent).toContain('Document constant b');
    expect(fixed.diff).toBeDefined();

    // CSV fix-annotations path
    const csvRes = await executeAiAction(
      {
        action: 'fix-annotations',
        tab: {
          filePath: '/ws/data.csv',
          relativePath: 'data.csv',
          kind: 'csv',
          language: 'plaintext',
          content: 'id,name\n1,Alice',
          selection: { type: 'cell', csvRow: 0, csvCol: 1, csvColumnName: 'name' },
        },
        annotations: [
          createAnnotation({
            filePath: '/ws/data.csv',
            relativePath: 'data.csv',
            target: { kind: 'csv-cell', row: 0, col: 1, columnName: 'name' },
            severity: 'fix',
            body: 'Check name',
            author: 'user',
          }),
        ],
      },
      MOCK_SETTINGS,
    );
    expect(csvRes.ok).toBe(true);
    expect(csvRes.proposedContent).toContain('Alice [reviewed]');
  });

  it('returns actionable error when gemini or openai-compatible API key is missing', async () => {
    const gemErr = await executeAiAction(makeCodeReq('review'), {
      ...MOCK_SETTINGS,
      aiProvider: 'gemini',
      aiApiKey: '',
    });
    expect(gemErr.ok).toBe(false);
    expect(gemErr.error).toContain('Gemini API key is missing');

    const oaiErr = await executeAiAction(makeCodeReq('review'), {
      ...MOCK_SETTINGS,
      aiProvider: 'openai-compatible',
      aiApiKey: '',
    });
    expect(oaiErr.ok).toBe(false);
    expect(oaiErr.error).toContain('OpenAI-compatible API key is missing');
  });

  it('parses structured JSON responses from Gemini and OpenAI-compatible adapters', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary: 'Cleaned trailing spaces',
                    proposedContent: 'export const a = 1;\nexport const b = 2;\n',
                  }),
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await executeAiAction(makeCodeReq('improve'), {
      ...MOCK_SETTINGS,
      aiProvider: 'gemini',
      aiApiKey: 'test-placeholder-key',
    });
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('gemini');
    expect(res.summary).toBe('Cleaned trailing spaces');
    expect(res.diff?.stats.removed).toBe(1);
    expect(res.diff?.stats.added).toBe(1);
  });
});
