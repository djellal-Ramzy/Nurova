import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.content.pages.title };
};

/** The six store pages; the list screen arrives with the pages editor. */
export default async function ContentPagesPage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  const copy = t.admin.content.pages;
  return (
    <RequirePermission permissions={['content.read']}>
      <AdminPageHeader title={copy.title} lead={copy.lead} />
    </RequirePermission>
  );
}
