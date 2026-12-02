import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { CustomerAuthShell } from '@/features/customer-auth/components/customer-auth-shell';
import { ConfirmEmailChange } from '@/features/customer-auth/components/email-link-forms';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Account pages are personal: never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.customer.confirmEmail.title, robots: { index: false, follow: false } };
};

export default async function ConfirmEmailPage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <CustomerAuthShell
      title={t.customer.confirmEmail.title}
    >
      <Suspense fallback={<Spinner />}>
        <ConfirmEmailChange />
      </Suspense>
    </CustomerAuthShell>
  );
}
