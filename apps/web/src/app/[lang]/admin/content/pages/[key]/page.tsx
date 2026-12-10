import { CONTENT_LOCALES, PAGE_KEYS, type PageKey } from '@nuvora/validation';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { defaultPageDraft } from '@/features/content/pages/page-defaults';
import { PageEditor } from '@/features/content/pages/page-editor';
import { getDictionary } from '@/i18n/dictionaries';
import { resolveI18n } from '@/i18n/server';

type PageEditorProps = { params: Promise<{ lang: string; key: string }> };

/** The six pages are known ahead, so each editor is prerendered like the rest of the admin. */
export const generateStaticParams = (): Array<{ key: PageKey }> => PAGE_KEYS.map((key) => ({ key }));

const isPageKey = (value: string): value is PageKey => (PAGE_KEYS as readonly string[]).includes(value);

/** The page key from the URL; anything outside the six pages is a 404. */
const resolvePageKey = async ({ params }: PageEditorProps): Promise<PageKey> => {
  const { key } = await params;
  if (!isPageKey(key)) notFound();
  return key;
};

export const generateMetadata = async (props: PageEditorProps): Promise<Metadata> => {
  const [{ t }, key] = await Promise.all([resolveI18n(props), resolvePageKey(props)]);
  return { title: t.admin.content.pages.names[key] };
};

/** The built-in copy is turned into Markdown here, on the server, so the client never loads all three dictionaries. */
export default async function ContentPageEditorPage(props: PageEditorProps): Promise<ReactNode> {
  const key = await resolvePageKey(props);
  const dictionaries = Object.fromEntries(CONTENT_LOCALES.map((locale) => [locale, getDictionary(locale)])) as Parameters<typeof defaultPageDraft>[1];
  return (
    <RequirePermission permissions={['content.read']}>
      <PageEditor pageKey={key} defaults={defaultPageDraft(key, dictionaries)} />
    </RequirePermission>
  );
}
