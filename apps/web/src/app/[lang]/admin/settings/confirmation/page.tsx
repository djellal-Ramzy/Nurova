import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { ConfirmationSettingsScreen } from '@/features/confirmation-settings/components/confirmation-settings-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.confirmationSettings.title };
};

export default function ConfirmationSettingsPage(): ReactNode {
  return (
    <RequirePermission permissions={['settings.read']}>
      <ConfirmationSettingsScreen />
    </RequirePermission>
  );
}
