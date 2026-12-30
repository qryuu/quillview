import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  tokenizeDocument,
  tokenizeLine,
} from '../../src/core/highlighter';

describe('highlighter engine', () => {
  it('detects languages from file paths and special filenames', () => {
    expect(detectLanguage('src/main.ts')).toBe('typescript');
    expect(detectLanguage('src/app.jsx')).toBe('javascript');
    expect(detectLanguage('samples/sample_script.py')).toBe('python');
    expect(detectLanguage('package.json')).toBe('json');
    expect(detectLanguage('samples/assets/companion-diagram.svg')).toBe('html');
    expect(detectLanguage('styles/app.css')).toBe('css');
    expect(detectLanguage('samples/showcase.md')).toBe('markdown');
    expect(detectLanguage('scripts/build.sh')).toBe('shell');
    expect(detectLanguage('.github/workflows/ci.yml')).toBe('yaml');
    expect(detectLanguage('Dockerfile')).toBe('shell');
    expect(detectLanguage('README.unknown')).toBe('plaintext');
  });

  it('tokenizes TypeScript multiline block comments, keywords, types, strings, and numbers', () => {
    const code = [
      '/* block start',
      ' * still comment */',
      'export const count: number = 42;',
      '// line comment',
    ].join('\n');

    const lines = tokenizeDocument(code, 'typescript');
    expect(lines[0]).toEqual([{ type: 'comment', text: '/* block start' }]);
    expect(lines[1]).toEqual([{ type: 'comment', text: ' * still comment */' }]);
    expect(lines[2].some((t) => t.type === 'keyword' && t.text === 'export')).toBe(true);
    expect(lines[2].some((t) => t.type === 'type' && t.text === 'number')).toBe(true);
    expect(lines[2].some((t) => t.type === 'number' && t.text === '42')).toBe(true);
    expect(lines[3]).toEqual([{ type: 'comment', text: '// line comment' }]);
  });

  it('tokenizes Python decorators, multiline docstrings, f-strings, and comments', () => {
    const py = [
      '@dataclass',
      'def greet(name: str) -> str:',
      '    """Docstring line 1',
      '    Docstring line 2"""',
      '    return f"Hello {name}"  # trailing',
    ].join('\n');

    const lines = tokenizeDocument(py, 'python');
    expect(lines[0]).toEqual([{ type: 'attr', text: '@dataclass' }]);
    expect(lines[1].some((t) => t.type === 'keyword' && t.text === 'def')).toBe(true);
    expect(lines[1].some((t) => t.type === 'type' && t.text === 'str')).toBe(true);
    expect(lines[2]).toEqual([
      { type: 'plain', text: '    ' },
      { type: 'string', text: '"""Docstring line 1' },
    ]);
    expect(lines[3]).toEqual([{ type: 'string', text: '    Docstring line 2"""' }]);
    expect(lines[4].some((t) => t.type === 'comment' && t.text === '# trailing')).toBe(true);
  });

  it('tokenizes JSON, HTML, CSS, Markdown, Shell, and YAML lines', () => {
    const jsonTokens = tokenizeLine('{"enabled": true, "count": 10}', 'json').tokens;
    expect(jsonTokens.some((t) => t.type === 'attr' && t.text === '"enabled"')).toBe(true);
    expect(jsonTokens.some((t) => t.type === 'keyword' && t.text === 'true')).toBe(true);
    expect(jsonTokens.some((t) => t.type === 'number' && t.text === '10')).toBe(true);

    const htmlTokens = tokenizeLine('<div class="card"><!-- note -->', 'html').tokens;
    expect(htmlTokens.some((t) => t.type === 'tag' && t.text === 'div')).toBe(true);
    expect(htmlTokens.some((t) => t.type === 'attr' && t.text === 'class')).toBe(true);
    expect(htmlTokens.some((t) => t.type === 'comment' && t.text === '<!-- note -->')).toBe(true);

    const cssTokens = tokenizeLine('  color: #38bdf8; /* accent */', 'css').tokens;
    expect(cssTokens.some((t) => t.type === 'attr' && t.text === 'color')).toBe(true);
    expect(cssTokens.some((t) => t.type === 'number' && t.text === '#38bdf8')).toBe(true);
    expect(cssTokens.some((t) => t.type === 'comment' && t.text === '/* accent */')).toBe(true);

    const mdLines = tokenizeDocument('# Heading\n```ts\nconst x = 1\n```', 'markdown');
    expect(mdLines[0]).toEqual([{ type: 'keyword', text: '# Heading' }]);
    expect(mdLines[2]).toEqual([{ type: 'string', text: 'const x = 1' }]);

    const shTokens = tokenizeLine('export PORT=${APP_PORT} # port', 'shell').tokens;
    expect(shTokens.some((t) => t.type === 'keyword' && t.text === 'export')).toBe(true);
    expect(shTokens.some((t) => t.type === 'attr' && t.text === '${APP_PORT}')).toBe(true);
    expect(shTokens.some((t) => t.type === 'comment' && t.text === '# port')).toBe(true);

    const yamlTokens = tokenizeLine('enabled: true # flag', 'yaml').tokens;
    expect(yamlTokens.some((t) => t.type === 'attr' && t.text === 'enabled')).toBe(true);
    expect(yamlTokens.some((t) => t.type === 'keyword' && t.text === 'true')).toBe(true);
  });
});
