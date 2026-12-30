import React, { createContext, useContext, useEffect, useMemo } from 'react';
import {
  resolveLocale,
  translate,
  type LocaleId,
  type LocaleSetting,
  type TranslationKey,
} from '../../shared/i18n';

interface I18nContextValue {
  locale: LocaleId;
  localeSetting: LocaleSetting;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  localeSetting: 'auto',
  t: (key, params) => translate('en', key, params),
});

interface I18nProviderProps {
  localeSetting: LocaleSetting;
  children: React.ReactNode;
}

export const I18nProvider: React.FC<I18nProviderProps> = ({
  localeSetting,
  children,
}) => {
  const locale = useMemo(() => {
    const browserLocale =
      typeof navigator !== 'undefined' ? navigator.language : undefined;
    return resolveLocale(localeSetting, browserLocale);
  }, [localeSetting]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      localeSetting,
      t: (key, params) => translate(locale, key, params),
    }),
    [locale, localeSetting]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
