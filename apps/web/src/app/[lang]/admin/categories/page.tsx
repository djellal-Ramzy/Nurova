import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { CategoriesScreen } from '@/features/catalog-structure/components/categories-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.catalog.categories.title };
};

export default function CategoriesPage(): ReactNode {
  return (
    <RequirePermission permissions={['products.read']}>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <CategoriesScreen />
      </Suspense>
    </RequirePermission>
  );
}
