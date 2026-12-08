import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { DiscountsScreen } from '@/features/discounts/components/discounts-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.discounts.title };
};

export default function DiscountsPage(): ReactNode {
  return (
    <RequirePermission permissions={['discounts.read']}>
      <DiscountsScreen />
    </RequirePermission>
  );
}
