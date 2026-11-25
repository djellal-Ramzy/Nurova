import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { CustomerAuthShell } from '@/features/customer-auth/components/customer-auth-shell';
import { CustomerSignInForm } from '@/features/customer-auth/components/sign-in-form';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Account pages are personal: never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.customer.signIn.title, robots: { index: false, follow: false } };
};

export default async function SignInPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return (
    <CustomerAuthShell
      title={t.customer.signIn.title}
      lead={t.customer.signIn.lead}
      footer={<>{t.customer.signIn.noAccount}{' '}<Link href={localizePath(locale, '/register')} className="font-medium text-foreground underline underline-offset-4">{t.customer.signIn.register}</Link></>}
    >
      <Suspense fallback={<Spinner />}>
        <CustomerSignInForm />
      </Suspense>
    </CustomerAuthShell>
  );
}
