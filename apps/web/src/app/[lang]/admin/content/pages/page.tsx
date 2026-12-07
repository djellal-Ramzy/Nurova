import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { PagesScreen } from '@/features/content/pages/pages-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.content.pages.title };
};

export default function ContentPagesPage(): ReactNode {
  return (
    <RequirePermission permissions={['content.read']}>
      <PagesScreen />
    </RequirePermission>
  );
}
