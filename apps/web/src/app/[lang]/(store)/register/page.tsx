import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { CustomerAuthShell } from '@/features/customer-auth/components/customer-auth-shell';
import { RegisterForm } from '@/features/customer-auth/components/register-form';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Account pages are personal: never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.customer.register.title, robots: { index: false, follow: false } };
};

export default async function RegisterPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return (
    <CustomerAuthShell
      title={t.customer.register.title}
      lead={t.customer.register.lead}
      footer={<>{t.customer.register.haveAccount}{' '}<Link href={localizePath(locale, '/sign-in')} className="font-medium text-foreground underline underline-offset-4">{t.customer.signIn.submit}</Link></>}
    >
      <Suspense fallback={<Spinner />}>
        <RegisterForm />
      </Suspense>
    </CustomerAuthShell>
  );
}
