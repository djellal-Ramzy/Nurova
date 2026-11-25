import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { CustomerAuthShell } from '@/features/customer-auth/components/customer-auth-shell';
import { WelcomeForm } from '@/features/customer-auth/components/welcome-form';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Account pages are personal: never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.customer.welcome.title, robots: { index: false, follow: false } };
};

export default async function WelcomePage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <CustomerAuthShell
      title={t.customer.welcome.title}
      lead={t.customer.welcome.lead}
    >
      <Suspense fallback={<Spinner />}>
        <WelcomeForm />
      </Suspense>
    </CustomerAuthShell>
  );
}
