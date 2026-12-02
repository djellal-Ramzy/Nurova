import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { CustomerAuthShell } from '@/features/customer-auth/components/customer-auth-shell';
import { ResetPasswordForm } from '@/features/customer-auth/components/email-link-forms';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Account pages are personal: never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.customer.reset.title, robots: { index: false, follow: false } };
};

export default async function ResetPasswordPage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <CustomerAuthShell
      title={t.customer.reset.title}
    >
      <Suspense fallback={<Spinner />}>
        <ResetPasswordForm />
      </Suspense>
    </CustomerAuthShell>
  );
}
