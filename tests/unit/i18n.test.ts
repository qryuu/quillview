import { describe, expect, it } from 'vitest';
import {
  getCatalog,
  getLocaleNativeLabel,
  isSupportedLocaleId,
  isValidLocaleSetting,
  resolveLocale,
  SUPPORTED_LOCALES,
  translate,
} from '../../src/shared/i18n';

describe('i18n catalog and locale resolution', () => {
  it('resolves auto locale from system locale strings with English fallback', () => {
    expect(resolveLocale('auto', 'ja')).toBe('ja');
    expect(resolveLocale('auto', 'ja-JP')).toBe('ja');
    expect(resolveLocale('auto', 'ja_JP')).toBe('ja');
    expect(resolveLocale('auto', 'en-US')).toBe('en');
    expect(resolveLocale('auto', 'fr-FR')).toBe('en');
    expect(resolveLocale('auto', undefined)).toBe('en');
  });

  it('respects explicit locale settings over system locale', () => {
    expect(resolveLocale('ja', 'en-US')).toBe('ja');
    expect(resolveLocale('en', 'ja-JP')).toBe('en');
  });

  it('validates supported locale IDs and settings', () => {
    expect(isSupportedLocaleId('ja')).toBe(true);
    expect(isSupportedLocaleId('en')).toBe(true);
    expect(isSupportedLocaleId('auto')).toBe(false);
    expect(isValidLocaleSetting('auto')).toBe(true);
    expect(isValidLocaleSetting('ja')).toBe(true);
    expect(isValidLocaleSetting('fr')).toBe(false);
  });

  it('keeps en and ja catalogs in exact key parity with non-empty translations', () => {
    const enCatalog = getCatalog('en');
    const jaCatalog = getCatalog('ja');
    const enKeys = Object.keys(enCatalog).sort();
    const jaKeys = Object.keys(jaCatalog).sort();

    expect(jaKeys).toEqual(enKeys);
    for (const key of enKeys) {
      expect(enCatalog[key as keyof typeof enCatalog].trim().length).toBeGreaterThan(0);
      expect(jaCatalog[key as keyof typeof jaCatalog].trim().length).toBeGreaterThan(0);
    }
  });

  it('interpolates parameters cleanly in both locales', () => {
    expect(
      translate('en', 'csv.rowCount', { filtered: '10,000', total: '10,000' })
    ).toBe('10,000 / 10,000 rows');
    expect(
      translate('ja', 'csv.rowCount', { filtered: '10,000', total: '10,000' })
    ).toBe('10,000 / 10,000 行');
    expect(translate('ja', 'status.selectionLines', { start: 5, end: 9 })).toBe(
      '5〜9 行目'
    );
  });

  it('exposes native labels for all supported locales', () => {
    expect(SUPPORTED_LOCALES.length).toBeGreaterThanOrEqual(2);
    expect(getLocaleNativeLabel('ja')).toBe('日本語');
    expect(getLocaleNativeLabel('en')).toBe('English');
  });
});
