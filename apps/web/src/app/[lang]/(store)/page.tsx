import { BadgeCheckIcon, LanguagesIcon, LockKeyholeIcon, ReceiptTextIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SparkBadge } from '@/components/brand/spark-badge';
import { buttonVariants } from '@/components/ui/button';
import { STOREFRONT_FEATURES } from '@/config/capabilities';
import { NovaMark } from '@/features/storefront/components/nova-mark';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';
import { cn } from '@/lib/utils';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: { absolute: t.meta.title }, description: t.meta.description };
};

const PROMISE_ICONS = [ReceiptTextIcon, LockKeyholeIcon, LanguagesIcon, BadgeCheckIcon] as const;

export default async function HomePage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const storeIsOpen = STOREFRONT_FEATURES.catalog;

  return (
    <>
      <section className="relative overflow-hidden border-b bg-card">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 md:grid-cols-[1.25fr_1fr] md:py-24">
          <div className="flex flex-col items-start">
            {storeIsOpen ? null : <SparkBadge className="mb-6">{t.home.preOpening}</SparkBadge>}
            <h1 className="max-w-[16ch] text-4xl font-bold leading-[1.15] tracking-[-0.015em] sm:type-display-l lg:type-display-xl">
              {t.home.heroTitle}
            </h1>
            <p className="mt-6 max-w-xl type-body-l text-muted-foreground">{t.home.heroLead}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="#how-it-works" className={buttonVariants({ size: 'lg' })}>
                {t.home.heroPrimary}
              </Link>
              <Link href={localizePath(locale, '/about')} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
                {t.home.heroSecondary}
              </Link>
            </div>
          </div>
          <NovaMark className="mx-auto w-full max-w-xs md:max-w-sm" />
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-20" aria-labelledby="steps-title">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
          <h2 id="steps-title" className="max-w-xl type-h2 sm:type-h1">
            {t.home.stepsTitle}
          </h2>
          <ol className="mt-10 grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {t.home.steps.map((step, index) => (
              <li key={step.title} className="flex flex-col gap-3 bg-card p-6">
                <span
                  aria-hidden
                  className="tabular flex size-9 items-center justify-center rounded-full bg-primary font-heading text-sm font-semibold text-primary-foreground"
                >
                  {index + 1}
                </span>
                <h3 className="text-base font-semibold">{step.title}</h3>
                <p className="text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="promises-title" className="border-y bg-card">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
          <h2 id="promises-title" className="type-h2 sm:type-h1">
            {t.home.promisesTitle}
          </h2>
          <ul className="mt-10 grid gap-x-12 gap-y-10 md:grid-cols-2">
            {t.home.promises.map((promise, index) => {
              const Icon = PROMISE_ICONS[index] ?? BadgeCheckIcon;
              return (
                <li key={promise.title} className="flex gap-4">
                  <Icon aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
                  <div>
                    <h3 className="font-semibold">{promise.title}</h3>
                    <p className="mt-1 text-muted-foreground">{promise.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section aria-labelledby="help-title">
        <div className="mx-auto max-w-6xl px-4 pt-16 sm:px-6 md:pt-20">
          <div
            className={cn(
              // A brand-aurora field (fixed in both themes) with bone text: 5.6:1.
              'flex flex-col items-start gap-6 rounded-xl bg-brand-aurora px-6 py-10 text-brand-bone sm:px-10',
              'md:flex-row md:items-center md:justify-between',
            )}
          >
            <div className="max-w-xl">
              <h2 id="help-title" className="type-h2">
                {t.home.helpTitle}
              </h2>
              <p className="mt-2 text-brand-bone/85">{t.home.helpBody}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href={localizePath(locale, '/faq')}
                className="inline-flex h-12 items-center rounded-lg bg-brand-bone px-6 type-label text-brand-spruce transition-colors hover:bg-white"
              >
                {t.home.helpPrimary}
              </Link>
              <Link
                href={localizePath(locale, '/contact')}
                className="inline-flex h-12 items-center rounded-lg border border-brand-bone/40 px-6 type-label transition-colors hover:bg-white/10"
              >
                {t.home.helpSecondary}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
