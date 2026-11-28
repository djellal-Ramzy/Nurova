import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { ShippingSettingsScreen } from '@/features/shipping-settings/components/shipping-settings-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.shipping.title };
};

export default function ShippingSettingsPage(): ReactNode {
  return (
    <RequirePermission permissions={['shipping.read']}>
      <ShippingSettingsScreen />
    </RequirePermission>
  );
}
