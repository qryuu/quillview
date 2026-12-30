import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyLineEnding,
  decodeText,
  detectEncoding,
  detectLineEnding,
  encodeText,
} from '../../src/core/encoding';

const SAMPLES_DIR = path.resolve(process.cwd(), 'samples');

describe('encoding engine', () => {
  it('detects UTF-8 BOM, pure ASCII, and UTF-8 Japanese text', () => {
    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]);
    expect(detectEncoding(bomBytes)).toEqual({
      encoding: 'utf-8-bom',
      confidence: 'certain',
      hasBom: true,
    });

    const asciiBytes = new TextEncoder().encode('hello,world\n1,2\n');
    expect(detectEncoding(asciiBytes)).toEqual({
      encoding: 'utf-8',
      confidence: 'high',
      hasBom: false,
    });

    const utf8JpBytes = new TextEncoder().encode('名前,部署\n田中 太郎,開発基盤\n');
    expect(detectEncoding(utf8JpBytes)).toEqual({
      encoding: 'utf-8',
      confidence: 'high',
      hasBom: false,
    });
  });

  it('detects and roundtrips genuine Shift_JIS / CP932 sample file', () => {
    const raw = fs.readFileSync(path.join(SAMPLES_DIR, 'sales_sjis.csv'));
    const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);

    const detected = detectEncoding(bytes);
    expect(detected.encoding).toBe('shift_jis');
    expect(detected.confidence).toBe('high');
    expect(detected.hasBom).toBe(false);

    const decoded = decodeText(bytes);
    expect(decoded.encoding).toBe('shift_jis');
    expect(decoded.lineEnding).toBe('CRLF');
    expect(decoded.text).toContain('売上高');
    expect(decoded.text).toContain('東京本社');
    expect(decoded.text).toContain('株式会社サンプル');
    expect(decoded.text).toContain('①年間契約');
    expect(decoded.text).toContain('㈱サンプル商事');

    const reencoded = encodeText(decoded.text, 'shift_jis', { strict: true });
    expect(reencoded.lossy).toBe(false);
    expect(reencoded.unmappable).toEqual([]);
    expect(Buffer.from(reencoded.bytes)).toEqual(raw);
  });

  it('preserves ASCII backslash and tilde bytes in Shift_JIS', () => {
    const text = 'C:\\path\\to\\file~1.txt';
    const encoded = encodeText(text, 'shift_jis', { strict: true });
    expect(encoded.lossy).toBe(false);
    expect(Array.from(encoded.bytes).filter((b) => b === 0x5c)).toHaveLength(3);
    expect(Array.from(encoded.bytes).filter((b) => b === 0x7e)).toHaveLength(1);

    const decoded = decodeText(encoded.bytes, 'shift_jis');
    expect(decoded.text).toBe(text);
  });

  it('handles unmappable characters in strict vs lossy Shift_JIS mode', () => {
    const text = '売上😀テスト€😀';
    expect(() => encodeText(text, 'shift_jis', { strict: true })).toThrow(
      /cannot be represented in shift_jis/i,
    );

    const lossy = encodeText(text, 'shift_jis', { strict: false });
    expect(lossy.lossy).toBe(true);
    expect(lossy.unmappable).toEqual(['😀', '€']);

    const decoded = decodeText(lossy.bytes, 'shift_jis');
    expect(decoded.text).toBe('売上?テスト??');
  });

  it('encodes and decodes UTF-8 BOM and preserves LF/CRLF line endings', () => {
    const input = 'line1\nline2\n';
    const encoded = encodeText(input, 'utf-8-bom', { lineEnding: 'CRLF' });
    expect(encoded.bytes[0]).toBe(0xef);
    expect(encoded.bytes[1]).toBe(0xbb);
    expect(encoded.bytes[2]).toBe(0xbf);

    const decoded = decodeText(encoded.bytes);
    expect(decoded.encoding).toBe('utf-8-bom');
    expect(decoded.lineEnding).toBe('CRLF');
    expect(decoded.text).toBe('line1\r\nline2\r\n');

    expect(detectLineEnding('a\r\nb\r\n')).toBe('CRLF');
    expect(detectLineEnding('a\nb\n')).toBe('LF');
    expect(applyLineEnding('a\r\nb\nc', 'LF')).toBe('a\nb\nc');
  });
});
