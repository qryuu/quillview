import type { EncodingId, LineEnding } from './types';

export interface EncodingDetectionResult {
  encoding: EncodingId;
  confidence: 'certain' | 'high' | 'fallback';
  hasBom: boolean;
}

export interface DecodeTextResult {
  text: string;
  encoding: EncodingId;
  lineEnding: LineEnding;
}

export interface EncodeTextOptions {
  strict?: boolean;
  lineEnding?: LineEnding;
}

export interface EncodeTextResult {
  bytes: Uint8Array;
  unmappable: string[];
  lossy: boolean;
}

const UTF8_BOM_0 = 0xef;
const UTF8_BOM_1 = 0xbb;
const UTF8_BOM_2 = 0xbf;

let cachedShiftJisReverseMap: Map<string, Uint8Array> | null = null;

function hasUtf8Bom(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 3 &&
    bytes[0] === UTF8_BOM_0 &&
    bytes[1] === UTF8_BOM_1 &&
    bytes[2] === UTF8_BOM_2
  );
}

function isPureAscii(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) {
      return false;
    }
  }
  return true;
}

function isShiftJisLead(b: number): boolean {
  return (b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc);
}

function isShiftJisTrail(b: number): boolean {
  return (b >= 0x40 && b <= 0x7e) || (b >= 0x80 && b <= 0xfc);
}

function scoreShiftJisBytes(bytes: Uint8Array): number {
  let score = 0;
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i];
    if (b1 < 0x80) {
      i += 1;
      continue;
    }
    if (b1 >= 0xa1 && b1 <= 0xdf) {
      // Half-width katakana
      score += 1;
      i += 1;
      continue;
    }
    if (isShiftJisLead(b1) && i + 1 < bytes.length && isShiftJisTrail(bytes[i + 1])) {
      // Valid CP932 2-byte sequence
      score += 3;
      i += 2;
      continue;
    }
    return 0;
  }
  return score;
}

export function detectEncoding(bytes: Uint8Array): EncodingDetectionResult {
  if (hasUtf8Bom(bytes)) {
    return { encoding: 'utf-8-bom', confidence: 'certain', hasBom: true };
  }

  if (isPureAscii(bytes)) {
    return { encoding: 'utf-8', confidence: 'high', hasBom: false };
  }

  try {
    const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
    utf8Decoder.decode(bytes);
    return { encoding: 'utf-8', confidence: 'high', hasBom: false };
  } catch {
    // Not valid UTF-8; probe Shift_JIS / CP932
  }

  try {
    const sjisDecoder = new TextDecoder('shift_jis', { fatal: true });
    sjisDecoder.decode(bytes);
    if (scoreShiftJisBytes(bytes) > 0) {
      return { encoding: 'shift_jis', confidence: 'high', hasBom: false };
    }
  } catch {
    // Not valid Shift_JIS
  }

  return { encoding: 'utf-8', confidence: 'fallback', hasBom: false };
}

export function detectLineEnding(text: string): LineEnding {
  let crlfCount = 0;
  let lfOnlyCount = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      if (i > 0 && text[i - 1] === '\r') {
        crlfCount += 1;
      } else {
        lfOnlyCount += 1;
      }
    }
  }
  if (crlfCount > 0 && crlfCount >= lfOnlyCount) {
    return 'CRLF';
  }
  return 'LF';
}

export function applyLineEnding(text: string, lineEnding: LineEnding): string {
  const normalizedLf = text.replace(/\r\n/g, '\n');
  if (lineEnding === 'CRLF') {
    return normalizedLf.replace(/\n/g, '\r\n');
  }
  return normalizedLf;
}

export function decodeText(bytes: Uint8Array, encoding?: EncodingId): DecodeTextResult {
  const resolvedEncoding = encoding ?? detectEncoding(bytes).encoding;
  let payload = bytes;
  let decoderLabel: string = 'utf-8';

  if (resolvedEncoding === 'utf-8-bom') {
    if (hasUtf8Bom(bytes)) {
      payload = bytes.subarray(3);
    }
    decoderLabel = 'utf-8';
  } else if (resolvedEncoding === 'shift_jis') {
    decoderLabel = 'shift_jis';
  }

  const decoder = new TextDecoder(decoderLabel, { fatal: false });
  const text = decoder.decode(payload);
  const lineEnding = detectLineEnding(text);

  return {
    text,
    encoding: resolvedEncoding,
    lineEnding,
  };
}

function getShiftJisReverseMap(): Map<string, Uint8Array> {
  if (cachedShiftJisReverseMap !== null) {
    return cachedShiftJisReverseMap;
  }

  const map = new Map<string, Uint8Array>();

  // 1. Preserve standard ASCII 0x00..0x7F (including 0x5C '\' and 0x7E '~')
  for (let b = 0x00; b <= 0x7f; b++) {
    map.set(String.fromCharCode(b), Uint8Array.of(b));
  }

  const decoder = new TextDecoder('shift_jis', { fatal: true });

  // 2. Half-width Katakana 0xA1..0xDF
  const singleBuf = new Uint8Array(1);
  for (let b = 0xa1; b <= 0xdf; b++) {
    singleBuf[0] = b;
    try {
      const ch = decoder.decode(singleBuf);
      if (ch.length === 1 && !map.has(ch)) {
        map.set(ch, Uint8Array.of(b));
      }
    } catch {
      // Skip invalid single byte
    }
  }

  // 3. Probe 2-byte CP932 pairs: standard JIS ranges first, then NEC/IBM extensions
  const leadRanges: ReadonlyArray<readonly [number, number]> = [
    [0x81, 0x84],
    [0x88, 0x9f],
    [0xe0, 0xea],
    // Extension ranges
    [0x87, 0x87],
    [0xed, 0xee],
    [0xfa, 0xfc],
  ];

  const trailRanges: ReadonlyArray<readonly [number, number]> = [
    [0x40, 0x7e],
    [0x80, 0xfc],
  ];

  const pairBuf = new Uint8Array(2);
  for (const [leadStart, leadEnd] of leadRanges) {
    for (let lead = leadStart; lead <= leadEnd; lead++) {
      pairBuf[0] = lead;
      for (const [trailStart, trailEnd] of trailRanges) {
        for (let trail = trailStart; trail <= trailEnd; trail++) {
          pairBuf[1] = trail;
          try {
            const decoded = decoder.decode(pairBuf);
            if (decoded.length > 0 && !map.has(decoded)) {
              map.set(decoded, Uint8Array.of(lead, trail));
            }
          } catch {
            // Unmapped CP932 code point
          }
        }
      }
    }
  }

  cachedShiftJisReverseMap = map;
  return map;
}

export function encodeText(
  text: string,
  encoding: EncodingId,
  options?: EncodeTextOptions,
): EncodeTextResult {
  const prepared = options?.lineEnding ? applyLineEnding(text, options.lineEnding) : text;

  if (encoding === 'utf-8') {
    const encoder = new TextEncoder();
    return {
      bytes: encoder.encode(prepared),
      unmappable: [],
      lossy: false,
    };
  }

  if (encoding === 'utf-8-bom') {
    const encoder = new TextEncoder();
    const body = encoder.encode(prepared);
    const bytes = new Uint8Array(3 + body.length);
    bytes[0] = UTF8_BOM_0;
    bytes[1] = UTF8_BOM_1;
    bytes[2] = UTF8_BOM_2;
    bytes.set(body, 3);
    return {
      bytes,
      unmappable: [],
      lossy: false,
    };
  }

  // Shift_JIS (CP932) encoding
  const reverseMap = getShiftJisReverseMap();
  const out: number[] = [];
  const unmappableSet = new Set<string>();
  const unmappable: string[] = [];

  for (const ch of prepared) {
    const mapped = reverseMap.get(ch);
    if (mapped !== undefined) {
      for (let i = 0; i < mapped.length; i++) {
        out.push(mapped[i]);
      }
    } else {
      if (options?.strict) {
        throw new Error(`Character "${ch}" cannot be represented in shift_jis`);
      }
      out.push(0x3f); // '?'
      if (!unmappableSet.has(ch)) {
        unmappableSet.add(ch);
        unmappable.push(ch);
      }
    }
  }

  return {
    bytes: Uint8Array.from(out),
    unmappable,
    lossy: unmappable.length > 0,
  };
}
