import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { OverviewScreen } from '@/features/admin/overview/overview-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.overview.title };
};

export default function AdminOverviewPage(): ReactNode {
  return <OverviewScreen />;
}
