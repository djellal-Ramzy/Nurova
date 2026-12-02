import { ArrowRightIcon, BadgeCheckIcon, LanguagesIcon, LockKeyholeIcon, ReceiptTextIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { SparkBadge } from '@/components/brand/spark-badge';
import { buttonVariants } from '@/components/ui/button';
import { STOREFRONT_FEATURES } from '@/config/capabilities';
import {
  HeroShowcase,
  HeroShowcaseSkeleton,
  HomeCategories,
  HomeSectionSkeleton,
  NewArrivals,
} from '@/features/storefront/components/home-catalog';
import { NovaMark } from '@/features/storefront/components/nova-mark';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';
import { cn } from '@/lib/utils';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: { absolute: t.meta.title }, description: t.meta.description };
};

const PROMISE_ICONS = [ReceiptTextIcon, LockKeyholeIcon, LanguagesIcon, BadgeCheckIcon] as const;

/** Entrance motion for hero copy: transform and opacity only, skipped under reduced motion. */
const ENTER = 'animate-in fade-in slide-in-from-bottom-3 fill-mode-both duration-700 motion-reduce:animate-none';

export default async function HomePage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const storeIsOpen = STOREFRONT_FEATURES.catalog;

  return (
    <div className="-mb-16 bg-surface-sunken pb-20">
      {/* Hero: the squid-ink band (design system HomeHero), dark tokens scoped to it. */}
      <section aria-labelledby="hero-title" className="dark bg-squid-ink text-foreground">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 pt-12 pb-24 sm:px-6 md:grid-cols-[1.1fr_1fr] md:gap-14 md:pt-16 md:pb-32 lg:pt-20">
          <div className="flex flex-col items-start">
            {storeIsOpen ? null : <SparkBadge className={cn('mb-6', ENTER)}>{t.home.preOpening}</SparkBadge>}
            <h1
              id="hero-title"
              className={cn('max-w-[15ch] text-4xl leading-[1.12] font-semibold tracking-[-0.02em] sm:type-display-l lg:type-display-xl', ENTER)}
            >
              {t.home.heroTitle}
            </h1>
            <p className={cn('mt-6 max-w-xl type-body-l text-muted-foreground delay-100', ENTER)}>{t.home.heroLead}</p>
            <div className={cn('mt-8 flex flex-wrap gap-3 delay-200', ENTER)}>
              {storeIsOpen ? (
                <Link href={localizePath(locale, '/shop')} className={buttonVariants({ size: 'lg' })}>
                  {t.home.shopNow}
                  <ArrowRightIcon data-icon="inline-end" aria-hidden className="rtl:rotate-180" />
                </Link>
              ) : null}
              <Link href="#how-it-works" className={buttonVariants({ variant: 'outline', size: 'lg' })}>
                {t.home.heroPrimary}
              </Link>
            </div>
          </div>

          <div className="w-full">
            {storeIsOpen ? (
              <Suspense fallback={<HeroShowcaseSkeleton />}>
                <HeroShowcase locale={locale} t={t} />
              </Suspense>
            ) : (
              <NovaMark className="mx-auto w-full max-w-sm" />
            )}
          </div>
        </div>
      </section>

      <div className="relative mx-auto -mt-14 flex max-w-7xl flex-col gap-10 px-4 sm:px-6 md:-mt-20 md:gap-14">
        {storeIsOpen ? (
          <>
            <Suspense fallback={<div className="h-56 rounded-xl bg-card shadow-sm" />}>
              <HomeCategories locale={locale} t={t} />
            </Suspense>
            <Suspense fallback={<HomeSectionSkeleton />}>
              <NewArrivals locale={locale} t={t} />
            </Suspense>
          </>
        ) : null}

        <section id="how-it-works" className="scroll-mt-32 rounded-xl bg-card p-5 shadow-sm sm:p-8" aria-labelledby="steps-title">
          <h2 id="steps-title" className="max-w-xl type-h2">
            {t.home.stepsTitle}
          </h2>
          <ol className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {t.home.steps.map((step, index) => (
              <li key={step.title} className="flex flex-col gap-3">
                <span
                  aria-hidden
                  className="tabular flex size-10 items-center justify-center rounded-full bg-action font-heading text-sm font-semibold text-on-action"
                >
                  {index + 1}
                </span>
                <h3 className="text-base font-semibold">{step.title}</h3>
                <p className="text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="promises-title" className="flex flex-col gap-5">
          <h2 id="promises-title" className="type-h2">
            {t.home.promisesTitle}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {t.home.promises.map((promise, index) => {
              const Icon = PROMISE_ICONS[index] ?? BadgeCheckIcon;
              return (
                <li key={promise.title} className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-sm">
                  <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-dawn/15">
                    <Icon className="size-5 text-foreground" />
                  </span>
                  <h3 className="font-semibold">{promise.title}</h3>
                  <p className="text-sm text-muted-foreground">{promise.body}</p>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="help-title" className="dark">
          <div className="flex flex-col items-start gap-6 rounded-xl bg-nav-deep px-6 py-10 text-foreground sm:px-10 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <h2 id="help-title" className="type-h2">
                {t.home.helpTitle}
              </h2>
              <p className="mt-2 text-muted-foreground">{t.home.helpBody}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href={localizePath(locale, '/faq')} className={buttonVariants({ size: 'lg' })}>
                {t.home.helpPrimary}
              </Link>
              <Link href={localizePath(locale, '/contact')} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
                {t.home.helpSecondary}
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
