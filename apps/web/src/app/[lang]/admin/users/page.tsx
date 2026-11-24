import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { UsersScreen } from '@/features/users/components/users-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.users.title };
};

export default function UsersPage(): ReactNode {
  return (
    <RequirePermission permissions={['users.read']}>
      {/* The screen reads its filters from the URL (useSearchParams). */}
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <UsersScreen />
      </Suspense>
    </RequirePermission>
  );
}
