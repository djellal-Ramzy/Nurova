import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { CustomerAuthShell } from '@/features/customer-auth/components/customer-auth-shell';
import { ForgotPasswordForm } from '@/features/customer-auth/components/email-link-forms';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Account pages are personal: never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.customer.forgot.title, robots: { index: false, follow: false } };
};

export default async function ForgotPasswordPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return (
    <CustomerAuthShell
      title={t.customer.forgot.title}
      lead={t.customer.forgot.lead}
      footer={<Link href={localizePath(locale, '/sign-in')} className="underline underline-offset-4">{t.customer.forgot.back}</Link>}
    >
      <Suspense fallback={<Spinner />}>
        <ForgotPasswordForm />
      </Suspense>
    </CustomerAuthShell>
  );
}
