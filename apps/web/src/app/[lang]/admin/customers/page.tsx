import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { CustomersRoute } from '@/features/customers/components/customers-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.customers.title };
};

export default function CustomersPage(): ReactNode {
  return (
    <RequirePermission permissions={['customers.read']}>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <CustomersRoute />
      </Suspense>
    </RequirePermission>
  );
}
