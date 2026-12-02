import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { ReportsScreen } from '@/features/reports/components/reports-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.reports.title };
};

export default function ReportsPage(): ReactNode {
  return (
    <RequirePermission permissions={['reports.read']}>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <ReportsScreen />
      </Suspense>
    </RequirePermission>
  );
}
