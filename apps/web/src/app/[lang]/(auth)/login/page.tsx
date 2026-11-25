import { ArrowLeftIcon, ArrowRightIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { LanguageSwitcher } from '@/components/i18n/language-switcher';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { LoginForm } from '@/features/auth/components/login-form';
import { NovaMark } from '@/features/storefront/components/nova-mark';
import { directionOf, localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.auth.title, robots: { index: false, follow: false } };
};

const LOGO_HEIGHT = 32;

const FormFallback = (): ReactNode => (
  <div className="flex flex-col gap-6" aria-hidden>
    <Skeleton className="h-16 w-full" />
    <Skeleton className="h-16 w-full" />
    <Skeleton className="h-12 w-full" />
  </div>
);

export default async function LoginPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const BackIcon = directionOf(locale) === 'rtl' ? ArrowRightIcon : ArrowLeftIcon;

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1fr_1.1fr]">
      {/* Brand-spruce ground in both themes: the reversed logo is the only correct tone here. */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-brand-spruce p-10 text-brand-bone lg:flex">
        <LogoLink href={localizePath(locale, '/')} label={t.common.home} tone="reversed" size={LOGO_HEIGHT} />
        <NovaMark className="mx-auto w-full max-w-sm" />
        <p className="max-w-sm text-sm text-brand-bone/75">{t.auth.lead}</p>
      </aside>

      <main id="main" className="flex flex-col px-4 py-6 sm:px-8">
        <div className="flex items-center justify-between gap-4">
          <Link
            href={localizePath(locale, '/')}
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <BackIcon aria-hidden className="size-4" />
            {t.auth.backToStore}
          </Link>
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <div className="mb-8 lg:hidden">
            <LogoLink href={localizePath(locale, '/')} label={t.common.home} size={LOGO_HEIGHT} />
          </div>
          <h1 className="type-h1">{t.auth.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground lg:hidden">{t.auth.lead}</p>
          <div className="mt-8">
            <Suspense fallback={<FormFallback />}>
              <LoginForm />
            </Suspense>
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            <Link href={localizePath(locale, '/staff/forgot-password')} className="underline underline-offset-4 hover:text-foreground">
              {t.auth.forgotLink}
            </Link>
          </p>
          <p className="mt-2 text-sm text-muted-foreground">{t.auth.noSelfSignup}</p>
        </div>
      </main>
    </div>
  );
}
