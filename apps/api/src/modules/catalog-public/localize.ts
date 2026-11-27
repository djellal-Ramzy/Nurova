import type { ContentLocaleKey } from '@nuvora/contracts';

/** Columns of a text kept per language ("nameAr", "nameFr", "nameEn"). */
export type Localized = { ar: string | null; fr: string | null; en: string | null };

/** The text in `locale`, else Arabic (the required language), else null. */
export const pick = (locale: ContentLocaleKey, texts: Localized): string | null => texts[locale] ?? texts.ar;

/** A per-locale row in `locale`, else the Arabic one; says which it used. */
export const pickRow = <T extends { locale: string }>(
  locale: ContentLocaleKey,
  rows: readonly T[],
): { row: T; contentLocale: ContentLocaleKey } | null => {
  const exact = rows.find((row) => row.locale === locale);
  if (exact) return { row: exact, contentLocale: locale };
  const arabic = rows.find((row) => row.locale === 'ar');
  return arabic ? { row: arabic, contentLocale: 'ar' } : null;
};

const CONTENT_LOCALE_KEYS: readonly ContentLocaleKey[] = ['ar', 'fr', 'en'];

/**
 * Among rows sharing a slug (slugs are unique per language only), the one in
 * `locale`, else the Arabic one, else any.
 */
export const preferLocale = <T extends { locale: string }>(locale: ContentLocaleKey, rows: readonly T[]): T | undefined =>
  rows.find((row) => row.locale === locale) ?? rows.find((row) => row.locale === 'ar') ?? rows[0];

/** Slugs of the languages a product or category is written in (hreflang). */
export const alternatesOf = (rows: readonly { locale: string; slug: string }[]): Partial<Record<ContentLocaleKey, string>> =>
  Object.fromEntries(
    CONTENT_LOCALE_KEYS.flatMap((locale) => {
      const row = rows.find((candidate) => candidate.locale === locale);
      return row ? [[locale, row.slug]] : [];
    }),
  );

/** Storefront responses may be cached briefly by browsers and CDNs. */
export const PUBLIC_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';
