import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { StaffForgotPasswordForm } from '@/features/customer-accounts/components/staff-password-forms';
import { CustomerAuthShell } from '@/features/customer-auth/components/customer-auth-shell';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Outside the back-office gate: whoever opens it is signed out. Never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.auth.forgot.title, robots: { index: false, follow: false } };
};

export default async function StaffForgotPasswordPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return (
    <main id="main" className="flex min-h-dvh items-center bg-background">
      <CustomerAuthShell
        title={t.auth.forgot.title}
        lead={t.auth.forgot.lead}
        footer={<Link href={localizePath(locale, '/login')} className="underline underline-offset-4">{t.auth.submit}</Link>}
      >
        <Suspense fallback={<Spinner />}>
          <StaffForgotPasswordForm />
        </Suspense>
      </CustomerAuthShell>
    </main>
  );
}
