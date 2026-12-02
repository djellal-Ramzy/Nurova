import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AdminShell } from '@/features/admin/components/admin-shell';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return {
    title: { default: t.admin.brand, template: `%s · ${t.admin.brand}` },
    robots: { index: false, follow: false },
  };
};

type AdminLayoutProps = LocaleParams & { children: ReactNode };

export default async function AdminLayout(props: AdminLayoutProps): Promise<ReactNode> {
  await resolveI18n(props);
  return (
    <div className="min-h-dvh bg-background">
      <AdminShell>{props.children}</AdminShell>
    </div>
  );
}
