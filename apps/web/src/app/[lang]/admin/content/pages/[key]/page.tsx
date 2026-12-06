import { PAGE_KEYS, type PageKey } from '@nuvora/validation';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { resolveI18n } from '@/i18n/server';

type PageEditorProps = { params: Promise<{ lang: string; key: string }> };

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

/** One store page; the editor arrives with the pages editor. */
export default async function ContentPageEditorPage(props: PageEditorProps): Promise<ReactNode> {
  const [{ t }, key] = await Promise.all([resolveI18n(props), resolvePageKey(props)]);
  const copy = t.admin.content.pages;
  return (
    <RequirePermission permissions={['content.read']}>
      <AdminPageHeader title={copy.names[key]} lead={copy.lead} />
    </RequirePermission>
  );
}
