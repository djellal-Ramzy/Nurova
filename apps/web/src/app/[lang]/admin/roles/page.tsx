import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { RolesScreen } from '@/features/roles/components/roles-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.roles.title };
};

export default function RolesPage(): ReactNode {
  return (
    <RequirePermission permissions={['roles.read']}>
      <RolesScreen />
    </RequirePermission>
  );
}
