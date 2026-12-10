import { redirect } from 'next/navigation';
import { localizePath } from '@/i18n/config';
import { resolveLocale, type LocaleParams } from '@/i18n/server';

/** The content area opens on the homepage sections. */
export default async function ContentIndexPage(props: LocaleParams): Promise<never> {
  const locale = await resolveLocale(props);
  redirect(localizePath(locale, '/admin/content/home'));
}
