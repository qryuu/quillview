import type { LanguageId, TokenSpan, TokenType, TokenizerState } from './types';

const TS_JS_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'declare',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'is',
  'keyof',
  'let',
  'namespace',
  'new',
  'null',
  'of',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'yield',
]);

const TS_JS_TYPES = new Set([
  'Array',
  'bigint',
  'boolean',
  'Date',
  'Error',
  'Map',
  'never',
  'number',
  'object',
  'Promise',
  'Record',
  'Set',
  'string',
  'symbol',
  'Uint8Array',
  'unknown',
  'any',
]);

const PYTHON_KEYWORDS = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'False',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'None',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'self',
  'True',
  'try',
  'while',
  'with',
  'yield',
]);

const PYTHON_TYPES = new Set([
  'Any',
  'bool',
  'bytes',
  'dict',
  'Dict',
  'float',
  'int',
  'list',
  'List',
  'Optional',
  'set',
  'Set',
  'str',
  'tuple',
  'Tuple',
  'Union',
]);

const SHELL_KEYWORDS = new Set([
  'break',
  'case',
  'cd',
  'continue',
  'do',
  'done',
  'echo',
  'elif',
  'else',
  'esac',
  'exit',
  'export',
  'fi',
  'for',
  'function',
  'if',
  'in',
  'local',
  'readonly',
  'return',
  'set',
  'then',
  'unset',
  'until',
  'while',
]);

export function detectLanguage(filePath: string): LanguageId {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  const lastSlash = normalized.lastIndexOf('/');
  const base = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  const dotIdx = base.lastIndexOf('.');
  const ext = dotIdx >= 0 ? base.slice(dotIdx) : '';

  switch (ext) {
    case '.ts':
    case '.tsx':
    case '.mts':
    case '.cts':
      return 'typescript';
    case '.js':
    case '.jsx':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.py':
    case '.pyw':
      return 'python';
    case '.json':
    case '.jsonc':
      return 'json';
    case '.html':
    case '.htm':
    case '.xml':
    case '.svg':
      return 'html';
    case '.css':
    case '.scss':
    case '.less':
      return 'css';
    case '.md':
    case '.markdown':
    case '.mdx':
      return 'markdown';
    case '.sh':
    case '.bash':
    case '.zsh':
      return 'shell';
    case '.yml':
    case '.yaml':
      return 'yaml';
    default:
      if (base === 'dockerfile' || base === 'makefile') {
        return 'shell';
      }
      return 'plaintext';
  }
}

function pushToken(tokens: TokenSpan[], type: TokenType, text: string): void {
  if (text.length === 0) {
    return;
  }
  const prev = tokens[tokens.length - 1];
  if (prev && prev.type === type) {
    prev.text += text;
  } else {
    tokens.push({ type, text });
  }
}

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  );
}

function isIdentPart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return isIdentStart(ch) || (code >= 48 && code <= 57);
}

function isDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function readQuotedString(line: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    i += 1;
  }
  return line.length;
}

function readNumberLiteral(line: string, start: number): number {
  let i = start;
  if (
    line[i] === '0' &&
    i + 1 < line.length &&
    (line[i + 1] === 'x' ||
      line[i + 1] === 'X' ||
      line[i + 1] === 'b' ||
      line[i + 1] === 'B' ||
      line[i + 1] === 'o' ||
      line[i + 1] === 'O')
  ) {
    i += 2;
    while (i < line.length && /[0-9a-fA-F_]/.test(line[i])) {
      i += 1;
    }
    return i;
  }

  while (i < line.length && (isDigit(line[i]) || line[i] === '_')) {
    i += 1;
  }
  if (i < line.length && line[i] === '.' && i + 1 < line.length && isDigit(line[i + 1])) {
    i += 1;
    while (i < line.length && (isDigit(line[i]) || line[i] === '_')) {
      i += 1;
    }
  }
  if (i < line.length && (line[i] === 'e' || line[i] === 'E')) {
    let j = i + 1;
    if (j < line.length && (line[j] === '+' || line[j] === '-')) {
      j += 1;
    }
    if (j < line.length && isDigit(line[j])) {
      i = j;
      while (i < line.length && (isDigit(line[i]) || line[i] === '_')) {
        i += 1;
      }
    }
  }
  return i;
}

function tokenizeTsJs(
  line: string,
  state: TokenizerState,
): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let inBlockComment = Boolean(state.inBlockComment);
  let blockQuoteDelim = state.blockQuoteDelim ?? null;
  let i = 0;

  while (i < line.length) {
    if (inBlockComment) {
      const endIdx = line.indexOf('*/', i);
      if (endIdx === -1) {
        pushToken(tokens, 'comment', line.slice(i));
        i = line.length;
      } else {
        pushToken(tokens, 'comment', line.slice(i, endIdx + 2));
        i = endIdx + 2;
        inBlockComment = false;
      }
      continue;
    }

    if (blockQuoteDelim === '`') {
      let closed = false;
      let j = i;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === '`') {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      pushToken(tokens, 'string', line.slice(i, j));
      i = j;
      if (closed) {
        blockQuoteDelim = null;
      }
      continue;
    }

    const ch = line[i];

    if (ch === '/' && i + 1 < line.length && line[i + 1] === '/') {
      pushToken(tokens, 'comment', line.slice(i));
      break;
    }

    if (ch === '/' && i + 1 < line.length && line[i + 1] === '*') {
      const endIdx = line.indexOf('*/', i + 2);
      if (endIdx === -1) {
        pushToken(tokens, 'comment', line.slice(i));
        inBlockComment = true;
        break;
      }
      pushToken(tokens, 'comment', line.slice(i, endIdx + 2));
      i = endIdx + 2;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const end = readQuotedString(line, i, ch);
      pushToken(tokens, 'string', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '`') {
      let j = i + 1;
      let closed = false;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === '`') {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      pushToken(tokens, 'string', line.slice(i, j));
      i = j;
      if (!closed) {
        blockQuoteDelim = '`';
      }
      continue;
    }

    if (isDigit(ch)) {
      const end = readNumberLiteral(line, i);
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < line.length && isIdentPart(line[end])) {
        end += 1;
      }
      const word = line.slice(i, end);
      if (TS_JS_KEYWORDS.has(word)) {
        pushToken(tokens, 'keyword', word);
      } else if (TS_JS_TYPES.has(word) || /^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        pushToken(tokens, 'type', word);
      } else {
        pushToken(tokens, 'plain', word);
      }
      i = end;
      continue;
    }

    if ('{}()[];,.:?'.includes(ch)) {
      pushToken(tokens, 'punctuation', ch);
      i += 1;
      continue;
    }

    if ('+-*/%=<>!&|^~'.includes(ch)) {
      pushToken(tokens, 'operator', ch);
      i += 1;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return {
    tokens,
    nextState: { inBlockComment, blockQuoteDelim },
  };
}

function tokenizePython(
  line: string,
  state: TokenizerState,
): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let blockQuoteDelim = state.blockQuoteDelim ?? null;
  let i = 0;

  while (i < line.length) {
    if (blockQuoteDelim === '"""' || blockQuoteDelim === "'''") {
      const endIdx = line.indexOf(blockQuoteDelim, i);
      if (endIdx === -1) {
        pushToken(tokens, 'string', line.slice(i));
        break;
      }
      pushToken(tokens, 'string', line.slice(i, endIdx + 3));
      i = endIdx + 3;
      blockQuoteDelim = null;
      continue;
    }

    const ch = line[i];

    if (ch === '#') {
      pushToken(tokens, 'comment', line.slice(i));
      break;
    }

    if (line.startsWith('"""', i) || line.startsWith("'''", i)) {
      const delim = line.slice(i, i + 3);
      const endIdx = line.indexOf(delim, i + 3);
      if (endIdx === -1) {
        pushToken(tokens, 'string', line.slice(i));
        blockQuoteDelim = delim;
        break;
      }
      pushToken(tokens, 'string', line.slice(i, endIdx + 3));
      i = endIdx + 3;
      continue;
    }

    if (
      (ch === 'f' || ch === 'r' || ch === 'b' || ch === 'u' || ch === 'F' || ch === 'R') &&
      i + 1 < line.length &&
      (line[i + 1] === '"' || line[i + 1] === "'")
    ) {
      if (line.startsWith('"""', i + 1) || line.startsWith("'''", i + 1)) {
        const delim = line.slice(i + 1, i + 4);
        const endIdx = line.indexOf(delim, i + 4);
        if (endIdx === -1) {
          pushToken(tokens, 'string', line.slice(i));
          blockQuoteDelim = delim;
          break;
        }
        pushToken(tokens, 'string', line.slice(i, endIdx + 3));
        i = endIdx + 3;
        continue;
      }
      const end = readQuotedString(line, i + 1, line[i + 1]);
      pushToken(tokens, 'string', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const end = readQuotedString(line, i, ch);
      pushToken(tokens, 'string', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '@') {
      let end = i + 1;
      while (end < line.length && (isIdentPart(line[end]) || line[end] === '.')) {
        end += 1;
      }
      pushToken(tokens, 'attr', line.slice(i, end));
      i = end;
      continue;
    }

    if (isDigit(ch)) {
      const end = readNumberLiteral(line, i);
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < line.length && isIdentPart(line[end])) {
        end += 1;
      }
      const word = line.slice(i, end);
      if (PYTHON_KEYWORDS.has(word)) {
        pushToken(tokens, 'keyword', word);
      } else if (PYTHON_TYPES.has(word)) {
        pushToken(tokens, 'type', word);
      } else {
        pushToken(tokens, 'plain', word);
      }
      i = end;
      continue;
    }

    if ('{}()[];,.:'.includes(ch)) {
      pushToken(tokens, 'punctuation', ch);
      i += 1;
      continue;
    }

    if ('+-*/%=<>!&|^~'.includes(ch)) {
      pushToken(tokens, 'operator', ch);
      i += 1;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return {
    tokens,
    nextState: { blockQuoteDelim },
  };
}

function tokenizeJson(line: string): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    if (ch === '"') {
      const end = readQuotedString(line, i, '"');
      let lookahead = end;
      while (lookahead < line.length && (line[lookahead] === ' ' || line[lookahead] === '\t')) {
        lookahead += 1;
      }
      const isKey = lookahead < line.length && line[lookahead] === ':';
      pushToken(tokens, isKey ? 'attr' : 'string', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '-' && i + 1 < line.length && isDigit(line[i + 1])) {
      const end = readNumberLiteral(line, i + 1);
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (isDigit(ch)) {
      const end = readNumberLiteral(line, i);
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < line.length && isIdentPart(line[end])) {
        end += 1;
      }
      const word = line.slice(i, end);
      if (word === 'true' || word === 'false' || word === 'null') {
        pushToken(tokens, 'keyword', word);
      } else {
        pushToken(tokens, 'plain', word);
      }
      i = end;
      continue;
    }

    if ('{}[]:,'.includes(ch)) {
      pushToken(tokens, 'punctuation', ch);
      i += 1;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return { tokens, nextState: {} };
}

function tokenizeHtml(
  line: string,
  state: TokenizerState,
): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let inBlockComment = Boolean(state.inBlockComment);
  let i = 0;

  while (i < line.length) {
    if (inBlockComment) {
      const endIdx = line.indexOf('-->', i);
      if (endIdx === -1) {
        pushToken(tokens, 'comment', line.slice(i));
        break;
      }
      pushToken(tokens, 'comment', line.slice(i, endIdx + 3));
      i = endIdx + 3;
      inBlockComment = false;
      continue;
    }

    if (line.startsWith('<!--', i)) {
      const endIdx = line.indexOf('-->', i + 4);
      if (endIdx === -1) {
        pushToken(tokens, 'comment', line.slice(i));
        inBlockComment = true;
        break;
      }
      pushToken(tokens, 'comment', line.slice(i, endIdx + 3));
      i = endIdx + 3;
      continue;
    }

    if (line[i] === '<') {
      const closeBracket = line.indexOf('>', i + 1);
      const tagEnd = closeBracket === -1 ? line.length : closeBracket + 1;
      let j = i + 1;
      if (j < tagEnd && line[j] === '/') {
        pushToken(tokens, 'punctuation', '</');
        j += 1;
      } else if (j < tagEnd && line[j] === '!') {
        pushToken(tokens, 'punctuation', '<!');
        j += 1;
      } else {
        pushToken(tokens, 'punctuation', '<');
      }

      // Tag name
      const nameStart = j;
      while (j < tagEnd && /[A-Za-z0-9_:-]/.test(line[j])) {
        j += 1;
      }
      if (j > nameStart) {
        pushToken(tokens, 'tag', line.slice(nameStart, j));
      }

      // Attributes inside tag
      while (j < tagEnd) {
        const c = line[j];
        if (c === '"' || c === "'") {
          const end = readQuotedString(line, j, c);
          const boundedEnd = Math.min(end, tagEnd);
          pushToken(tokens, 'string', line.slice(j, boundedEnd));
          j = boundedEnd;
          continue;
        }
        if (c === '>' || (c === '/' && j + 1 < tagEnd && line[j + 1] === '>')) {
          if (c === '/') {
            pushToken(tokens, 'punctuation', '/>');
            j += 2;
          } else {
            pushToken(tokens, 'punctuation', '>');
            j += 1;
          }
          continue;
        }
        if (c === '=') {
          pushToken(tokens, 'operator', '=');
          j += 1;
          continue;
        }
        if (/[A-Za-z_:]/.test(c)) {
          const attrStart = j;
          while (j < tagEnd && /[A-Za-z0-9_:-]/.test(line[j])) {
            j += 1;
          }
          pushToken(tokens, 'attr', line.slice(attrStart, j));
          continue;
        }
        pushToken(tokens, 'plain', c);
        j += 1;
      }

      i = tagEnd;
      continue;
    }

    pushToken(tokens, 'plain', line[i]);
    i += 1;
  }

  return { tokens, nextState: { inBlockComment } };
}

function tokenizeCss(
  line: string,
  state: TokenizerState,
): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let inBlockComment = Boolean(state.inBlockComment);
  let i = 0;

  while (i < line.length) {
    if (inBlockComment) {
      const endIdx = line.indexOf('*/', i);
      if (endIdx === -1) {
        pushToken(tokens, 'comment', line.slice(i));
        break;
      }
      pushToken(tokens, 'comment', line.slice(i, endIdx + 2));
      i = endIdx + 2;
      inBlockComment = false;
      continue;
    }

    const ch = line[i];

    if (line.startsWith('/*', i)) {
      const endIdx = line.indexOf('*/', i + 2);
      if (endIdx === -1) {
        pushToken(tokens, 'comment', line.slice(i));
        inBlockComment = true;
        break;
      }
      pushToken(tokens, 'comment', line.slice(i, endIdx + 2));
      i = endIdx + 2;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const end = readQuotedString(line, i, ch);
      pushToken(tokens, 'string', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '@') {
      let end = i + 1;
      while (end < line.length && /[A-Za-z0-9_-]/.test(line[end])) {
        end += 1;
      }
      pushToken(tokens, 'keyword', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '#' && i + 1 < line.length && /[0-9a-fA-F]/.test(line[i + 1])) {
      let end = i + 1;
      while (end < line.length && /[0-9a-fA-F]/.test(line[end])) {
        end += 1;
      }
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (isDigit(ch)) {
      let end = readNumberLiteral(line, i);
      while (end < line.length && /[a-zA-Z%]/.test(line[end])) {
        end += 1;
      }
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (/[A-Za-z_-]/.test(ch)) {
      let end = i + 1;
      while (end < line.length && /[A-Za-z0-9_-]/.test(line[end])) {
        end += 1;
      }
      let look = end;
      while (look < line.length && (line[look] === ' ' || line[look] === '\t')) {
        look += 1;
      }
      const type: TokenType = look < line.length && line[look] === ':' ? 'attr' : 'plain';
      pushToken(tokens, type, line.slice(i, end));
      i = end;
      continue;
    }

    if ('{}()[];:,.'.includes(ch)) {
      pushToken(tokens, 'punctuation', ch);
      i += 1;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return { tokens, nextState: { inBlockComment } };
}

function tokenizeMarkdown(
  line: string,
  state: TokenizerState,
): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let blockQuoteDelim = state.blockQuoteDelim ?? null;
  const trimmed = line.trimStart();

  if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
    const fence = trimmed.slice(0, 3);
    pushToken(tokens, 'punctuation', line);
    if (blockQuoteDelim === fence) {
      blockQuoteDelim = null;
    } else if (blockQuoteDelim === null) {
      blockQuoteDelim = fence;
    }
    return { tokens, nextState: { blockQuoteDelim } };
  }

  if (blockQuoteDelim !== null) {
    pushToken(tokens, 'string', line);
    return { tokens, nextState: { blockQuoteDelim } };
  }

  if (/^#{1,6}\s/.test(trimmed) || /^#{1,6}$/.test(trimmed)) {
    pushToken(tokens, 'keyword', line);
    return { tokens, nextState: { blockQuoteDelim } };
  }

  if (trimmed.startsWith('>')) {
    pushToken(tokens, 'comment', line);
    return { tokens, nextState: { blockQuoteDelim } };
  }

  let i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      const end = line.indexOf('`', i + 1);
      if (end !== -1) {
        pushToken(tokens, 'string', line.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    pushToken(tokens, 'plain', line[i]);
    i += 1;
  }

  return { tokens, nextState: { blockQuoteDelim } };
}

function tokenizeShell(line: string): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    if (ch === '#') {
      pushToken(tokens, 'comment', line.slice(i));
      break;
    }

    if (ch === '"' || ch === "'") {
      const end = readQuotedString(line, i, ch);
      pushToken(tokens, 'string', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === '$') {
      let end = i + 1;
      if (end < line.length && line[end] === '{') {
        const closeBrace = line.indexOf('}', end + 1);
        end = closeBrace === -1 ? line.length : closeBrace + 1;
      } else {
        while (end < line.length && isIdentPart(line[end])) {
          end += 1;
        }
      }
      pushToken(tokens, 'attr', line.slice(i, end));
      i = end;
      continue;
    }

    if (isDigit(ch)) {
      const end = readNumberLiteral(line, i);
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < line.length && isIdentPart(line[end])) {
        end += 1;
      }
      const word = line.slice(i, end);
      pushToken(tokens, SHELL_KEYWORDS.has(word) ? 'keyword' : 'plain', word);
      i = end;
      continue;
    }

    if ('|&;()<>'.includes(ch)) {
      pushToken(tokens, 'operator', ch);
      i += 1;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return { tokens, nextState: {} };
}

function tokenizeYaml(line: string): { tokens: TokenSpan[]; nextState: TokenizerState } {
  const tokens: TokenSpan[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    if (ch === '#') {
      pushToken(tokens, 'comment', line.slice(i));
      break;
    }

    if (ch === '"' || ch === "'") {
      const end = readQuotedString(line, i, ch);
      pushToken(tokens, 'string', line.slice(i, end));
      i = end;
      continue;
    }

    if (ch === ':' && (i + 1 === line.length || line[i + 1] === ' ')) {
      pushToken(tokens, 'punctuation', ':');
      i += 1;
      continue;
    }

    if (ch === '-' && (i + 1 === line.length || line[i + 1] === ' ')) {
      pushToken(tokens, 'punctuation', '-');
      i += 1;
      continue;
    }

    if (isDigit(ch)) {
      const end = readNumberLiteral(line, i);
      pushToken(tokens, 'number', line.slice(i, end));
      i = end;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1;
      while (end < line.length && /[A-Za-z0-9_.-]/.test(line[end])) {
        end += 1;
      }
      const word = line.slice(i, end);
      const isKey = end < line.length && line[end] === ':';
      if (isKey) {
        pushToken(tokens, 'attr', word);
      } else if (
        word === 'true' ||
        word === 'false' ||
        word === 'null' ||
        word === 'yes' ||
        word === 'no'
      ) {
        pushToken(tokens, 'keyword', word);
      } else {
        pushToken(tokens, 'plain', word);
      }
      i = end;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return { tokens, nextState: {} };
}

export function tokenizeLine(
  line: string,
  language: LanguageId,
  state: TokenizerState = {},
): { tokens: TokenSpan[]; nextState: TokenizerState } {
  if (line.length === 0) {
    return {
      tokens: [],
      nextState: {
        inBlockComment: state.inBlockComment,
        blockQuoteDelim: state.blockQuoteDelim ?? null,
      },
    };
  }

  switch (language) {
    case 'typescript':
    case 'javascript':
      return tokenizeTsJs(line, state);
    case 'python':
      return tokenizePython(line, state);
    case 'json':
      return tokenizeJson(line);
    case 'html':
      return tokenizeHtml(line, state);
    case 'css':
      return tokenizeCss(line, state);
    case 'markdown':
      return tokenizeMarkdown(line, state);
    case 'shell':
      return tokenizeShell(line);
    case 'yaml':
      return tokenizeYaml(line);
    case 'plaintext':
    default:
      return { tokens: [{ type: 'plain', text: line }], nextState: {} };
  }
}

export function tokenizeDocument(text: string, language: LanguageId): TokenSpan[][] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const result: TokenSpan[][] = new Array(lines.length);
  let state: TokenizerState = {};

  for (let i = 0; i < lines.length; i++) {
    const tokenized = tokenizeLine(lines[i], language, state);
    result[i] = tokenized.tokens;
    state = tokenized.nextState;
  }

  return result;
}
