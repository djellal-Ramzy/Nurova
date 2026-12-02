export const LOCALES = ['ar', 'fr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/** Arabic first: Nuvora sells in Algeria. Visitors are still matched on Accept-Language. */
export const DEFAULT_LOCALE: Locale = 'ar';

/** Remembers an explicit language choice across visits. Not sensitive. */
export const LOCALE_COOKIE = 'nv_locale';

export type Direction = 'rtl' | 'ltr';

type LocaleDefinition = {
  /** Name of the language written in that language. */
  label: string;
  direction: Direction;
  /** BCP 47 tag used for Intl formatting and the `lang` attribute. */
  intl: string;
};

export const LOCALE_DEFINITIONS: Record<Locale, LocaleDefinition> = {
  ar: { label: 'العربية', direction: 'rtl', intl: 'ar-DZ' },
  fr: { label: 'Français', direction: 'ltr', intl: 'fr-DZ' },
  en: { label: 'English', direction: 'ltr', intl: 'en-GB' },
};

export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (LOCALES as readonly string[]).includes(value);

export const directionOf = (locale: Locale): Direction => LOCALE_DEFINITIONS[locale].direction;

/** Prefixes an app path ("/shop") with the locale segment ("/fr/shop"). */
export const localizePath = (locale: Locale, path: string): string => {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return normalized === '/' ? `/${locale}` : `/${locale}${normalized}`;
};

/** Swaps the locale segment of a pathname, keeping the rest of the URL. */
export const switchLocalePath = (pathname: string, target: Locale): string => {
  const [, first, ...rest] = pathname.split('/');
  const remainder = isLocale(first) ? rest : [first, ...rest].filter(Boolean);
  return localizePath(target, `/${remainder.join('/')}`);
};
