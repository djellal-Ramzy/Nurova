'use client';

import { createContext, use, useMemo, type ReactNode } from 'react';
import type { Locale } from './config';
import { directionOf, type Direction } from './config';
import type { Dictionary } from './dictionaries';

type I18nContextValue = {
  locale: Locale;
  direction: Direction;
  t: Dictionary;
};

const I18nContext = createContext<I18nContextValue | null>(null);

type I18nProviderProps = {
  locale: Locale;
  dictionary: Dictionary;
  children: ReactNode;
};

/** Makes the active locale and its dictionary available to Client Components. */
export const I18nProvider = ({ locale, dictionary, children }: I18nProviderProps): ReactNode => {
  const value = useMemo(
    () => ({ locale, direction: directionOf(locale), t: dictionary }),
    [locale, dictionary],
  );
  return <I18nContext value={value}>{children}</I18nContext>;
};

export const useI18n = (): I18nContextValue => {
  const context = use(I18nContext);
  if (!context) throw new Error('useI18n must be used inside <I18nProvider>');
  return context;
};
