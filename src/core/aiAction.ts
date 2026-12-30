import { parseCsv, serializeCsv, updateCsvCell } from './csv';
import { computeLineDiff } from './diff';
import type {
  AiActionRequest,
  AiActionResult,
  Annotation,
  AppSettings,
} from './types';

function getRelevantAnnotations(req: AiActionRequest): Annotation[] {
  const open = req.annotations.filter((ann) => ann.status === 'open');
  const matching = open.filter(
    (ann) =>
      ann.filePath === req.tab.filePath ||
      ann.relativePath === req.tab.relativePath,
  );
  return matching.length > 0 ? matching : open;
}

function getLineCommentPrefix(language: AiActionRequest['tab']['language']): string {
  switch (language) {
    case 'python':
    case 'shell':
    case 'yaml':
      return '#';
    case 'html':
      return '<!--';
    case 'css':
      return '/*';
    default:
      return '//';
  }
}

function formatInlineComment(
  language: AiActionRequest['tab']['language'],
  text: string,
): string {
  const prefix = getLineCommentPrefix(language);
  if (prefix === '<!--') {
    return `<!-- ${text} -->`;
  }
  if (prefix === '/*') {
    return `/* ${text} */`;
  }
  return `${prefix} ${text}`;
}

function buildMockProposal(req: AiActionRequest, relevantAnns: Annotation[]): {
  summary: string;
  proposedContent?: string;
} {
  const content = req.tab.content;
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.length === 0 ? [] : normalized.split('\n');
  const lineCount = lines.length;

  if (req.action === 'explain') {
    const selInfo =
      req.tab.selection.type === 'none'
        ? 'entire document'
        : `${req.tab.selection.type} selection`;
    const summaryLines = [
      `Explained \`${req.tab.relativePath}\` (${req.tab.kind}, ${req.tab.language}, ${lineCount} lines) focusing on ${selInfo}.`,
      `Open annotations: ${relevantAnns.length}.`,
    ];
    if (lines.length > 0) {
      summaryLines.push(`Preview starts with: "${lines[0].slice(0, 80)}"`);
    }
    return { summary: summaryLines.join(' ') };
  }

  if (req.action === 'review') {
    const trailingSpaces = lines.filter((l) => /[ \t]+$/.test(l)).length;
    const findings: string[] = [];
    if (trailingSpaces > 0) {
      findings.push(`${trailingSpaces} line(s) contain trailing whitespace`);
    }
    if (relevantAnns.length > 0) {
      findings.push(`${relevantAnns.length} open review annotation(s) queued`);
    }
    if (findings.length === 0) {
      findings.push('structure looks consistent with no obvious formatting issues');
    }
    return {
      summary: `Review for \`${req.tab.relativePath}\`: ${findings.join('; ')}.`,
    };
  }

  // Edit-producing actions: 'improve' | 'fix-annotations' | 'custom'
  if (req.tab.kind === 'csv') {
    let table = parseCsv(content);
    let updatedCells = 0;

    if (req.action === 'fix-annotations') {
      for (const ann of relevantAnns) {
        const target = ann.target;
        if (target.kind === 'csv-cell') {
          const row = table.rows.find((r) => r.index === target.row);
          if (row && target.col >= 0 && target.col < row.cells.length) {
            const currentVal = row.cells[target.col];
            const nextVal = currentVal.trim();
            const patchedVal =
              nextVal !== currentVal ? nextVal : `${currentVal} [reviewed]`.trim();
            table = updateCsvCell(table, target.row, target.col, patchedVal);
            updatedCells += 1;
          }
        }
      }
    }

    if (updatedCells === 0) {
      // Trim surrounding whitespace on cells or update selected cell cleanly
      for (const row of table.rows) {
        for (let c = 0; c < row.cells.length; c++) {
          const trimmed = row.cells[c].trim();
          if (trimmed !== row.cells[c]) {
            table = updateCsvCell(table, row.index, c, trimmed);
            updatedCells += 1;
          }
        }
      }
    }

    if (updatedCells === 0 && table.rows.length > 0 && table.rows[0].cells.length > 0) {
      const targetRow = req.tab.selection.csvRow ?? 0;
      const targetCol = req.tab.selection.csvCol ?? 0;
      const row = table.rows.find((r) => r.index === targetRow) ?? table.rows[0];
      const col = targetCol < row.cells.length ? targetCol : 0;
      table = updateCsvCell(
        table,
        row.index,
        col,
        `${row.cells[col]} [ai-checked]`.trim(),
      );
      updatedCells = 1;
    }

    const proposedContent = serializeCsv(table, ',', 'LF');
    return {
      summary: `Applied CSV ${req.action} to \`${req.tab.relativePath}\` (${updatedCells} cell(s) updated).`,
      proposedContent,
    };
  }

  // Code or Markdown
  const editedLines = lines.map((l) => l.replace(/[ \t]+$/, ''));

  if (req.action === 'fix-annotations' && relevantAnns.length > 0) {
    // Apply annotations in reverse line order so line numbers stay accurate
    const lineAnns = relevantAnns
      .filter((a) => a.target.kind === 'line-range')
      .sort((a, b) => {
        const la = a.target.kind === 'line-range' ? a.target.startLine : 0;
        const lb = b.target.kind === 'line-range' ? b.target.startLine : 0;
        return lb - la;
      });

    for (const ann of lineAnns) {
      if (ann.target.kind === 'line-range') {
        const insertAt = Math.max(0, Math.min(editedLines.length, ann.target.startLine - 1));
        const note = formatInlineComment(
          req.tab.language,
          `QuillView (${ann.severity}): ${ann.body}`,
        );
        editedLines.splice(insertAt, 0, note);
      }
    }

    const nonLineAnns = relevantAnns.filter((a) => a.target.kind !== 'line-range');
    if (nonLineAnns.length > 0) {
      if (req.tab.kind === 'markdown') {
        editedLines.push('');
        editedLines.push('<!-- QuillView Review Notes -->');
        for (const ann of nonLineAnns) {
          editedLines.push(`> **Note (${ann.severity}):** ${ann.body}`);
        }
      } else {
        for (const ann of nonLineAnns) {
          editedLines.push(
            formatInlineComment(req.tab.language, `QuillView (${ann.severity}): ${ann.body}`),
          );
        }
      }
    }
  } else {
    const promptNote = req.customPrompt?.trim()
      ? req.customPrompt.trim()
      : `Applied ${req.action} pass`;
    if (req.tab.kind === 'markdown') {
      if (editedLines.join('\n') === normalized) {
        editedLines.push('');
        editedLines.push(`<!-- QuillView: ${promptNote} -->`);
      }
    } else {
      if (editedLines.join('\n') === normalized) {
        editedLines.push(formatInlineComment(req.tab.language, `QuillView: ${promptNote}`));
      }
    }
  }

  let proposedContent = editedLines.join('\n');
  if (proposedContent === content) {
    proposedContent =
      req.tab.kind === 'markdown'
        ? `${content}\n<!-- QuillView: ${req.action} -->`
        : `${content}\n${formatInlineComment(req.tab.language, `QuillView: ${req.action}`)}`;
  }

  return {
    summary: `Generated ${req.action} proposal for \`${req.tab.relativePath}\` (${relevantAnns.length} annotation(s) considered).`,
    proposedContent,
  };
}

function buildProviderPrompt(req: AiActionRequest): string {
  const openAnns = getRelevantAnnotations(req);
  const parts: string[] = [
    `Action: ${req.action}`,
    `File: ${req.tab.relativePath} (${req.tab.kind}, ${req.tab.language})`,
  ];
  if (req.customPrompt?.trim()) {
    parts.push(`Custom instruction: ${req.customPrompt.trim()}`);
  }
  if (req.tab.selection.type !== 'none') {
    parts.push(`Selection: ${JSON.stringify(req.tab.selection)}`);
  }
  if (openAnns.length > 0) {
    parts.push(`Open annotations:\n${JSON.stringify(openAnns, null, 2)}`);
  }
  parts.push(
    'Respond in JSON with shape {"summary": string, "proposedContent"?: string}. Only include "proposedContent" when proposing edits to the file.',
  );
  parts.push(`File content:\n\`\`\`\n${req.tab.content}\n\`\`\``);
  return parts.join('\n\n');
}

function parseProviderResponseText(
  rawText: string,
  originalContent: string,
): { summary: string; proposedContent?: string } {
  const trimmed = rawText.trim();
  const jsonFenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = jsonFenceMatch ? jsonFenceMatch[1].trim() : trimmed;

  if (candidate.startsWith('{')) {
    try {
      const parsed = JSON.parse(candidate) as {
        summary?: unknown;
        proposedContent?: unknown;
      };
      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
          ? parsed.summary
          : trimmed;
      const proposedContent =
        typeof parsed.proposedContent === 'string' &&
        parsed.proposedContent !== originalContent
          ? parsed.proposedContent
          : undefined;
      return { summary, proposedContent };
    } catch {
      // Fall back to plain summary text
    }
  }

  return { summary: trimmed };
}

async function callGeminiProvider(
  req: AiActionRequest,
  settings: AppSettings,
): Promise<AiActionResult> {
  const apiKey = settings.aiApiKey?.trim();
  if (!apiKey) {
    return {
      ok: false,
      provider: 'gemini',
      summary: '',
      error: 'Gemini API key is missing. Configure aiApiKey in Settings or QUILLVIEW_AI_API_KEY.',
    };
  }

  const baseUrl = (settings.aiBaseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(
    /\/+$/,
    '',
  );
  const model = settings.aiModel || 'gemini-2.5-flash';
  const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: buildProviderPrompt(req) }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        ok: false,
        provider: 'gemini',
        summary: '',
        error: `Gemini API error (${response.status}): ${errText || response.statusText}`,
      };
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!rawText) {
      return {
        ok: false,
        provider: 'gemini',
        summary: '',
        error: 'Gemini API returned an empty response.',
      };
    }

    const parsed = parseProviderResponseText(rawText, req.tab.content);
    const diff =
      parsed.proposedContent !== undefined
        ? computeLineDiff(req.tab.content, parsed.proposedContent)
        : undefined;

    return {
      ok: true,
      provider: 'gemini',
      summary: parsed.summary,
      proposedContent: parsed.proposedContent,
      diff,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'gemini',
      summary: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function isLocalLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

async function callOpenAiCompatibleProvider(
  req: AiActionRequest,
  settings: AppSettings,
): Promise<AiActionResult> {
  const baseUrl = (settings.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const apiKey = settings.aiApiKey?.trim() ?? '';
  if (!apiKey && !isLocalLoopbackUrl(baseUrl)) {
    return {
      ok: false,
      provider: 'openai-compatible',
      summary: '',
      error:
        'OpenAI-compatible API key is missing. Configure aiApiKey in Settings or QUILLVIEW_AI_API_KEY.',
    };
  }

  const model = settings.aiModel || 'gpt-4o-mini';
  const url = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content:
              'You are a precise code, markdown, and CSV companion assistant. Return valid JSON {"summary": string, "proposedContent"?: string}.',
          },
          { role: 'user', content: buildProviderPrompt(req) },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        ok: false,
        provider: 'openai-compatible',
        summary: '',
        error: `OpenAI-compatible API error (${response.status}): ${errText || response.statusText}`,
      };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content ?? '';
    if (!rawText) {
      return {
        ok: false,
        provider: 'openai-compatible',
        summary: '',
        error: 'OpenAI-compatible API returned an empty response.',
      };
    }

    const parsed = parseProviderResponseText(rawText, req.tab.content);
    const diff =
      parsed.proposedContent !== undefined
        ? computeLineDiff(req.tab.content, parsed.proposedContent)
        : undefined;

    return {
      ok: true,
      provider: 'openai-compatible',
      summary: parsed.summary,
      proposedContent: parsed.proposedContent,
      diff,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'openai-compatible',
      summary: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function executeAiAction(
  req: AiActionRequest,
  settings: AppSettings,
): Promise<AiActionResult> {
  if (settings.aiProvider === 'gemini') {
    return callGeminiProvider(req, settings);
  }

  if (settings.aiProvider === 'openai-compatible') {
    return callOpenAiCompatibleProvider(req, settings);
  }

  const relevantAnns = getRelevantAnnotations(req);
  const { summary, proposedContent } = buildMockProposal(req, relevantAnns);
  const diff =
    proposedContent !== undefined
      ? computeLineDiff(req.tab.content, proposedContent)
      : undefined;

  return {
    ok: true,
    provider: 'mock',
    summary,
    proposedContent,
    diff,
  };
}
