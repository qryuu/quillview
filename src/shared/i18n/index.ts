import { enCatalog } from './locales/en';
import { jaCatalog } from './locales/ja';
import {
  SUPPORTED_LOCALES,
  type LocaleId,
  type LocaleOption,
  type LocaleSetting,
  type TranslationCatalog,
  type TranslationKey,
} from './types';

export {
  SUPPORTED_LOCALES,
  type LocaleId,
  type LocaleOption,
  type LocaleSetting,
  type TranslationCatalog,
  type TranslationKey,
};

const CATALOGS: Record<LocaleId, TranslationCatalog> = {
  en: enCatalog,
  ja: jaCatalog,
};

export function isSupportedLocaleId(value: unknown): value is LocaleId {
  return value === 'en' || value === 'ja';
}

export function isValidLocaleSetting(value: unknown): value is LocaleSetting {
  return value === 'auto' || isSupportedLocaleId(value);
}

/**
 * Resolves a LocaleSetting ('auto' | LocaleId) against an OS/browser locale string
 * (e.g. 'ja-JP', 'ja', 'en-US') to a concrete supported LocaleId.
 */
export function resolveLocale(
  setting: LocaleSetting | undefined,
  systemLocale?: string
): LocaleId {
  if (setting && isSupportedLocaleId(setting)) {
    return setting;
  }

  const normalized = (systemLocale ?? '').trim().toLowerCase().replace(/_/g, '-');
  if (normalized === 'ja' || normalized.startsWith('ja-')) {
    return 'ja';
  }
  return 'en';
}

export function getCatalog(locale: LocaleId): TranslationCatalog {
  return CATALOGS[locale] ?? enCatalog;
}

export function translate(
  locale: LocaleId,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const catalog = getCatalog(locale);
  let template = catalog[key] ?? enCatalog[key] ?? key;

  if (params) {
    for (const [paramKey, paramValue] of Object.entries(params)) {
      template = template.replaceAll(`{${paramKey}}`, String(paramValue));
    }
  }

  return template;
}

export function getLocaleNativeLabel(locale: LocaleId): string {
  return SUPPORTED_LOCALES.find((opt) => opt.id === locale)?.nativeLabel ?? locale;
}
