import React, { useEffect, useMemo, useRef } from 'react';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { marked } from 'marked';
import mermaid from 'mermaid';
import type { SelectionState, TabState } from '../../core/types';
import { useI18n } from '../i18n/I18nContext';
import type { MarkdownViewMode } from '../state/useAppStore';

interface MarkdownPaneProps {
  tab: TabState;
  mode: MarkdownViewMode;
  theme: 'dark' | 'light';
  onChangeContent: (content: string) => void;
  onSelectParagraph: (selection: SelectionState) => void;
}

const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre, table';

export function resolveWorkspaceAssetPath(markdownRelPath: string, rawSrc: string): string {
  const src = rawSrc.trim();
  const normalizedBase = markdownRelPath.replace(/\\/g, '/');
  const baseParts = normalizedBase.split('/');
  baseParts.pop(); // remove markdown filename

  const srcClean = src.split(/[?#]/)[0];
  const segments = srcClean.startsWith('/')
    ? srcClean.slice(1).split('/')
    : [...baseParts, ...srcClean.replace(/\\/g, '/').split('/')];

  const resolved: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (resolved.length > 0) resolved.pop();
    } else {
      resolved.push(seg);
    }
  }
  return resolved.join('/');
}

function isExternalOrDataUri(src: string): boolean {
  return /^(?:https?:|data:|quillview-asset:|blob:|#|\/\/)/i.test(src.trim());
}

function renderMarkdownToSanitizedHtml(
  markdown: string,
  relativePath: string
): string {
  const normalizedMd = markdown.replace(/\r\n?/g, '\n');

  // 1. Protect fenced code blocks and inline code spans before KaTeX math pass
  const codePlaceholders: string[] = [];
  let working = normalizedMd.replace(/(^|\n)(```|~~~)[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, (match) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(match);
    return `@@QUILLVIEW_CODE_${idx}@@`;
  });

  working = working.replace(/`[^`\n]+`/g, (match) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(match);
    return `@@QUILLVIEW_CODE_${idx}@@`;
  });

  // 2. Render display math ($$...$$) and inline math ($...$) with KaTeX
  const mathPlaceholders: string[] = [];

  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
    const idx = mathPlaceholders.length;
    const html = katex.renderToString(expr.trim(), {
      displayMode: true,
      throwOnError: false,
    });
    mathPlaceholders.push(`<div class="katex-display-block">${html}</div>`);
    return `\n\n@@QUILLVIEW_MATH_${idx}@@\n\n`;
  });

  working = working.replace(/(?<!\\)\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (_m, expr: string) => {
    const idx = mathPlaceholders.length;
    const html = katex.renderToString(expr.trim(), {
      displayMode: false,
      throwOnError: false,
    });
    mathPlaceholders.push(html);
    return `@@QUILLVIEW_MATH_${idx}@@`;
  });

  // 3. Restore code placeholders before GFM markdown parsing
  working = working.replace(/@@QUILLVIEW_CODE_(\d+)@@/g, (_m, i: string) => {
    return codePlaceholders[Number(i)] ?? '';
  });

  // 4. Parse GFM Markdown
  let rawHtml = marked.parse(working, {
    gfm: true,
    breaks: false,
    async: false,
  });

  // 5. Restore KaTeX HTML placeholders
  rawHtml = rawHtml.replace(/<p>@@QUILLVIEW_MATH_(\d+)@@<\/p>/g, (_m, i: string) => {
    return mathPlaceholders[Number(i)] ?? '';
  });
  rawHtml = rawHtml.replace(/@@QUILLVIEW_MATH_(\d+)@@/g, (_m, i: string) => {
    return mathPlaceholders[Number(i)] ?? '';
  });

  // 6. Rewrite relative <img src="..."> paths deterministically against tab.relativePath
  const parsedDoc = new DOMParser().parseFromString(rawHtml, 'text/html');
  const images = parsedDoc.body.querySelectorAll('img');
  images.forEach((img) => {
    const src = img.getAttribute('src');
    if (src && !isExternalOrDataUri(src)) {
      const workspaceRelPath = resolveWorkspaceAssetPath(relativePath, src);
      img.setAttribute(
        'src',
        `quillview-asset://local/${encodeURIComponent(workspaceRelPath)}`
      );
    }
  });

  // 7. Assign deterministic data-paragraph-index sequentially on top-level block elements
  const topBlocks = Array.from(parsedDoc.body.children).filter((el) =>
    el.matches(BLOCK_SELECTOR)
  );
  topBlocks.forEach((el, idx) => {
    el.setAttribute('data-paragraph-index', String(idx));
  });

  // 8. Sanitize strictly with DOMPurify (allow scheme-less attribute tokens like type="checkbox" and #anchors while restricting URI schemes)
  const cleanHtml = DOMPurify.sanitize(parsedDoc.body.innerHTML, {
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|quillview-asset):|data:image\/(?:png|jpeg|gif|webp);|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
    ADD_TAGS: [
      'math',
      'semantics',
      'mrow',
      'mi',
      'mo',
      'mn',
      'msup',
      'msub',
      'mfrac',
      'mtext',
      'annotation',
    ],
    ADD_ATTR: ['data-paragraph-index', 'class', 'aria-hidden', 'encoding'],
  });

  // Defense-in-depth: strictly enforce allowed URI schemes on src/href attributes
  const verifyDoc = new DOMParser().parseFromString(cleanHtml, 'text/html');
  verifyDoc.body.querySelectorAll('[src], [href]').forEach((el) => {
    for (const attr of ['src', 'href'] as const) {
      const val = el.getAttribute(attr);
      if (!val) continue;
      const compact = val.replace(/[\u0000-\u0020]+/g, '');
      const allowed =
        /^(?:https?:|quillview-asset:|data:image\/(?:png|jpeg|gif|webp);|#)/i.test(
          compact
        );
      if (!allowed) {
        el.removeAttribute(attr);
      }
    }
  });

  return verifyDoc.body.innerHTML;
}

let mermaidCounter = 0;

export const MarkdownPane: React.FC<MarkdownPaneProps> = ({
  tab,
  mode,
  theme,
  onChangeContent,
  onSelectParagraph,
}) => {
  const { t } = useI18n();
  const previewRef = useRef<HTMLDivElement | null>(null);
  const selectionRef = useRef(tab.selection);
  selectionRef.current = tab.selection;

  const sanitizedHtml = useMemo(
    () => renderMarkdownToSanitizedHtml(tab.content, tab.relativePath),
    [tab.content, tab.relativePath]
  );

  // Inject sanitized HTML and render Mermaid diagrams post-render
  useEffect(() => {
    const container = previewRef.current;
    if (!container || mode === 'edit') return;

    let cancelled = false;
    container.innerHTML = sanitizedHtml;

    // Highlight active paragraph selection on initial render
    const currentSel = selectionRef.current;
    if (currentSel.type === 'paragraph' && currentSel.paragraphIndex !== undefined) {
      const target = container.querySelector(
        `[data-paragraph-index="${currentSel.paragraphIndex}"]`
      );
      if (target) {
        target.classList.add('selected-paragraph');
      }
    }

    const mermaidCodeBlocks = Array.from(
      container.querySelectorAll('pre > code.language-mermaid')
    );
    if (mermaidCodeBlocks.length === 0) return;

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: theme === 'dark' ? 'dark' : 'default',
    });

    (async () => {
      for (const codeEl of mermaidCodeBlocks) {
        if (cancelled) return;
        const pre = codeEl.parentElement;
        if (!pre) continue;
        const diagramSource = codeEl.textContent ?? '';
        const paragraphIdx = pre.getAttribute('data-paragraph-index');
        const renderId = `quillview-mermaid-${++mermaidCounter}`;

        try {
          const { svg } = await mermaid.render(renderId, diagramSource);
          if (cancelled) return;
          const wrapper = document.createElement('div');
          wrapper.className = 'mermaid-container';
          wrapper.setAttribute('data-testid', 'mermaid-diagram');
          if (paragraphIdx !== null) {
            wrapper.setAttribute('data-paragraph-index', paragraphIdx);
            const sel = selectionRef.current;
            if (
              sel.type === 'paragraph' &&
              sel.paragraphIndex === Number(paragraphIdx)
            ) {
              wrapper.classList.add('selected-paragraph');
            }
          }
          wrapper.innerHTML = DOMPurify.sanitize(svg, {
            USE_PROFILES: { svg: true, svgFilters: true, html: true },
            ADD_TAGS: ['foreignObject'],
            FORBID_TAGS: ['script', 'iframe', 'object', 'embed'],
            FORBID_ATTR: ['onerror', 'onload', 'onclick'],
          });
          pre.replaceWith(wrapper);
        } catch (err) {
          if (cancelled) return;
          const msg = document.createElement('div');
          msg.className = 'mermaid-fallback-error';
          msg.textContent = t('markdown.mermaidError', {
            message: err instanceof Error ? err.message : 'Unable to render diagram',
          });
          pre.prepend(msg);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sanitizedHtml, mode, theme]);

  // Update selected paragraph class when selection changes without re-rendering Mermaid SVGs
  useEffect(() => {
    const container = previewRef.current;
    if (!container || mode === 'edit') return;
    container.querySelectorAll('.selected-paragraph').forEach((el) => {
      el.classList.remove('selected-paragraph');
    });
    if (tab.selection.type === 'paragraph' && tab.selection.paragraphIndex !== undefined) {
      const target = container.querySelector(
        `[data-paragraph-index="${tab.selection.paragraphIndex}"]`
      );
      if (target) {
        target.classList.add('selected-paragraph');
      }
    }
  }, [tab.selection, mode]);

  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const targetEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-paragraph-index]'
    );
    if (!targetEl) return;
    const rawIdx = targetEl.getAttribute('data-paragraph-index');
    if (rawIdx === null) return;
    const paragraphIndex = Number.parseInt(rawIdx, 10);
    if (!Number.isFinite(paragraphIndex)) return;

    onSelectParagraph({
      type: 'paragraph',
      paragraphIndex,
      selectedText: (targetEl.textContent ?? '').trim().slice(0, 240),
    });
  };

  return (
    <div className="markdown-layout" data-testid="markdown-pane">
      {(mode === 'edit' || mode === 'split') && (
        <div className="markdown-editor-pane">
          <textarea
            className="markdown-textarea"
            value={tab.content}
            onChange={(e) => onChangeContent(e.target.value)}
            aria-label={t('markdown.editorAria')}
            data-testid="markdown-editor-textarea"
            spellCheck={false}
          />
        </div>
      )}

      {(mode === 'view' || mode === 'split') && (
        <div
          className="markdown-preview-pane"
          onClick={handlePreviewClick}
          data-testid="markdown-preview-pane"
        >
          <div ref={previewRef} className="markdown-body" data-testid="markdown-body" />
        </div>
      )}
    </div>
  );
};
