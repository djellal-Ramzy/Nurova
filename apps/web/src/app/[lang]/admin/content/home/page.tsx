import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { ContentNav } from '@/features/content/content-nav';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.content.home.title };
};

/** Homepage sections; the manager screen arrives with the sections UI. */
export default async function ContentHomePage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <RequirePermission permissions={['content.read']}>
      <AdminPageHeader title={t.admin.content.title} lead={t.admin.content.home.lead} />
      <ContentNav />
    </RequirePermission>
  );
}
