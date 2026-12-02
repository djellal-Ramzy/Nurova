import { notFound } from 'next/navigation';
import { isLocale, type Locale } from './config';
import { getDictionary, type Dictionary } from './dictionaries';

/** Route props of every page and layout below app/[lang]. */
export type LocaleParams = { params: Promise<{ lang: string }> };

/** Validates the [lang] segment; unknown locales render the 404 page. */
export const resolveLocale = async ({ params }: LocaleParams): Promise<Locale> => {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return lang;
};

export const resolveI18n = async (
  props: LocaleParams,
): Promise<{ locale: Locale; t: Dictionary }> => {
  const locale = await resolveLocale(props);
  return { locale, t: getDictionary(locale) };
};
