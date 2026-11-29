import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { RiskScreen } from '@/features/risk-admin/components/risk-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.risk.title };
};

export default function RiskPage(): ReactNode {
  return (
    <RequirePermission permissions={['customers.read']}>
      <RiskScreen />
    </RequirePermission>
  );
}
