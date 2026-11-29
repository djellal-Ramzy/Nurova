import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { CallQueueScreen } from '@/features/call-queue/components/call-queue-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.callQueue.title };
};

export default function CallQueuePage(): ReactNode {
  return (
    <RequirePermission permissions={['orders.confirm']}>
      <CallQueueScreen />
    </RequirePermission>
  );
}
