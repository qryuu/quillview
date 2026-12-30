import type {
  Annotation,
  AnnotationTarget,
  SelectionState,
  TabState,
} from './types';

function generateAnnotationId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 10);
  return `ann_${timePart}_${randPart}`;
}

export function createAnnotation(
  input: Omit<Annotation, 'id' | 'createdAt' | 'status'>,
): Annotation {
  return {
    id: generateAnnotationId(),
    filePath: input.filePath,
    relativePath: input.relativePath,
    target: input.target,
    severity: input.severity,
    body: input.body,
    status: 'open',
    author: input.author,
    createdAt: new Date().toISOString(),
  };
}

function formatTarget(target: AnnotationTarget): string {
  switch (target.kind) {
    case 'line-range':
      return target.startLine === target.endLine
        ? `Line ${target.startLine}`
        : `Lines ${target.startLine}-${target.endLine}`;
    case 'md-paragraph':
      return `Paragraph #${target.paragraphIndex}`;
    case 'csv-cell':
      return `CSV Row ${target.row}, Col ${target.col} (${target.columnName})`;
  }
}

function formatSelection(selection: SelectionState): string {
  switch (selection.type) {
    case 'lines': {
      const start = selection.startLine ?? 1;
      const end = selection.endLine ?? start;
      return start === end ? `Line ${start}` : `Lines ${start}-${end}`;
    }
    case 'paragraph':
      return `Paragraph #${selection.paragraphIndex ?? 0}`;
    case 'cell':
      return `CSV Row ${selection.csvRow ?? 0}, Col ${selection.csvCol ?? 0}${
        selection.csvColumnName ? ` (${selection.csvColumnName})` : ''
      }`;
    case 'none':
    default:
      return 'None';
  }
}

export function generateStructuredPrompt(params: {
  annotations: Annotation[];
  activeTab?: Pick<TabState, 'relativePath' | 'kind' | 'encoding' | 'content' | 'selection'>;
  workspaceRoot?: string;
  format?: 'markdown' | 'json';
}): string {
  const { annotations, activeTab, workspaceRoot, format = 'markdown' } = params;
  const openAnnotations = annotations.filter((ann) => ann.status === 'open');
  const resolvedCount = annotations.length - openAnnotations.length;

  if (format === 'json') {
    const payload = {
      workspaceRoot: workspaceRoot ?? null,
      activeTab: activeTab
        ? {
            relativePath: activeTab.relativePath,
            kind: activeTab.kind,
            encoding: activeTab.encoding,
            selection: activeTab.selection,
          }
        : null,
      openCount: openAnnotations.length,
      resolvedCount,
      annotations: openAnnotations.map((ann) => ({
        id: ann.id,
        relativePath: ann.relativePath,
        severity: ann.severity,
        author: ann.author,
        target: ann.target,
        body: ann.body,
        createdAt: ann.createdAt,
      })),
    };
    return JSON.stringify(payload, null, 2);
  }

  const lines: string[] = [];
  lines.push('# QuillView Review Instructions');
  lines.push('');

  if (workspaceRoot) {
    lines.push(`- **Workspace**: \`${workspaceRoot}\``);
  }

  if (activeTab) {
    lines.push(
      `- **Active File**: \`${activeTab.relativePath}\` (${activeTab.kind}, ${activeTab.encoding})`,
    );
    lines.push(`- **Active Selection**: ${formatSelection(activeTab.selection)}`);
    if (activeTab.selection.selectedText) {
      const trimmed = activeTab.selection.selectedText.trim();
      if (trimmed.length > 0) {
        const preview = trimmed.length > 240 ? `${trimmed.slice(0, 240)}...` : trimmed;
        lines.push(`- **Selected Snippet**: \`${preview.replace(/\r?\n/g, ' ')}\``);
      }
    }
  }

  lines.push(`- **Open Annotations**: ${openAnnotations.length} (Resolved: ${resolvedCount})`);
  lines.push('');

  if (openAnnotations.length === 0) {
    lines.push('No open review annotations.');
    return lines.join('\n');
  }

  const byFile = new Map<string, Annotation[]>();
  for (const ann of openAnnotations) {
    const key = ann.relativePath || ann.filePath;
    const list = byFile.get(key);
    if (list) {
      list.push(ann);
    } else {
      byFile.set(key, [ann]);
    }
  }

  for (const [fileKey, items] of byFile.entries()) {
    lines.push(`## File: \`${fileKey}\``);
    lines.push('');
    for (let i = 0; i < items.length; i++) {
      const ann = items[i];
      const targetDesc = formatTarget(ann.target);
      lines.push(`${i + 1}. **[${ann.severity.toUpperCase()}]** ${targetDesc} *(by ${ann.author})*`);
      lines.push(`   - Instruction: ${ann.body}`);
      if (ann.target.snippet) {
        const snippetSingleLine = ann.target.snippet.replace(/\r?\n/g, ' ').trim();
        if (snippetSingleLine.length > 0) {
          lines.push(`   - Context: \`${snippetSingleLine}\``);
        }
      }
    }
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}
