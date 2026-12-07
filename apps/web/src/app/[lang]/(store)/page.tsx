import { ArrowRightIcon, BadgeCheckIcon, LanguagesIcon, LockKeyholeIcon, ReceiptTextIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { SparkBadge } from '@/components/brand/spark-badge';
import { Reveal, RevealGroup, RevealItem, WordReveal } from '@/components/motion/reveal';
import { buttonVariants } from '@/components/ui/button';
import { STOREFRONT_FEATURES } from '@/config/capabilities';
import { fetchPublicHome } from '@/features/content/content-api';
import { ContentHome, hasContentHome } from '@/features/content/storefront/home-sections';
import {
  HomeCategories,
  HomeCollections,
  HomeCollectionsSkeleton,
  HomeSectionSkeleton,
  NewArrivals,
} from '@/features/storefront/components/home-catalog';
import { HomeHeroArt } from '@/features/storefront/components/home-hero-art';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { resolveI18n, type LocaleParams } from '@/i18n/server';
import { cn } from '@/lib/utils';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: { absolute: t.meta.title }, description: t.meta.description };
};

const PROMISE_ICONS = [ReceiptTextIcon, LockKeyholeIcon, LanguagesIcon, BadgeCheckIcon] as const;

/** Hero choreography (seconds): title words first, then the lead, then the actions. */
const TITLE_DELAY = 0.1;
const LEAD_DELAY = 0.45;
const ACTIONS_DELAY = 0.6;
/** Let the steps card settle before its items start. */
const STEPS_DELAY = 0.15;

export default async function HomePage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const storeIsOpen = STOREFRONT_FEATURES.catalog;
  const home = await fetchPublicHome(locale);

  return hasContentHome(home, storeIsOpen) ? (
    <ContentHome home={home} locale={locale} t={t} storeOpen={storeIsOpen} />
  ) : (
    <BuiltInHome locale={locale} t={t} storeIsOpen={storeIsOpen} />
  );
}

/** The home page from the dictionary, shown until the homepage is arranged in the content admin. */
const BuiltInHome = ({ locale, t, storeIsOpen }: { locale: Locale; t: Dictionary; storeIsOpen: boolean }): ReactNode => {
  return (
    <div className="-mb-16 bg-surface-sunken pb-20">
      {/* Hero: 3D artwork on the hero-ink band, dark tokens scoped to it. */}
      <section
        aria-labelledby="hero-title"
        className="dark relative isolate flex flex-col overflow-hidden bg-linear-to-b from-hero-ink to-hero-ink-deep text-foreground"
      >
        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 pt-12 sm:px-6 md:pt-20 md:pb-44 lg:pt-24 lg:pb-52">
          <div className="flex max-w-xl flex-col items-start">
            {storeIsOpen ? null : (
              <Reveal immediate className="mb-6">
                <SparkBadge>{t.home.preOpening}</SparkBadge>
              </Reveal>
            )}
            <h1
              id="hero-title"
              className="max-w-[15ch] text-4xl leading-[1.12] font-semibold tracking-[-0.02em] text-balance drop-shadow-[0_2px_12px_rgba(13,27,41,0.6)] sm:type-display-l lg:type-display-xl"
            >
              <WordReveal text={t.home.heroTitle} delay={TITLE_DELAY} />
            </h1>
            <Reveal as="p" immediate delay={LEAD_DELAY} className="mt-6 max-w-lg type-body-l text-white/75">
              {t.home.heroLead}
            </Reveal>
            <Reveal immediate delay={ACTIONS_DELAY} className="mt-8 flex flex-wrap gap-3">
              {storeIsOpen ? (
                <Link href={localizePath(locale, '/shop')} className={buttonVariants({ size: 'lg' })}>
                  {t.home.shopNow}
                  <ArrowRightIcon data-icon="inline-end" aria-hidden className="rtl:rotate-180" />
                </Link>
              ) : null}
              <Link
                href="#how-it-works"
                className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'border-white/40 bg-white/5 backdrop-blur-sm hover:bg-white/10')}
              >
                {t.home.heroPrimary}
              </Link>
            </Reveal>
          </div>
        </div>
        <HomeHeroArt />
      </section>

      <div className="relative mx-auto -mt-16 flex max-w-7xl flex-col gap-10 px-4 sm:px-6 md:-mt-32 md:gap-14 lg:-mt-36">
        {storeIsOpen ? (
          <>
            <Suspense fallback={<HomeCollectionsSkeleton />}>
              <HomeCollections locale={locale} t={t} />
            </Suspense>
            <Suspense fallback={<div className="h-56 rounded-xl bg-card shadow-sm" />}>
              <HomeCategories locale={locale} t={t} />
            </Suspense>
            <Suspense fallback={<HomeSectionSkeleton />}>
              <NewArrivals locale={locale} t={t} />
            </Suspense>
          </>
        ) : null}

        <Reveal as="section" id="how-it-works" className="scroll-mt-32 rounded-xl bg-card p-5 shadow-sm sm:p-8" aria-labelledby="steps-title">
          <h2 id="steps-title" className="max-w-xl type-h2">
            {t.home.stepsTitle}
          </h2>
          <RevealGroup as="ol" delay={STEPS_DELAY} className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {t.home.steps.map((step, index) => (
              <RevealItem as="li" key={step.title} className="flex flex-col gap-3">
                <span
                  aria-hidden
                  className="tabular flex size-10 items-center justify-center rounded-full bg-action font-heading text-sm font-semibold text-on-action"
                >
                  {index + 1}
                </span>
                <h3 className="text-base font-semibold">{step.title}</h3>
                <p className="text-sm text-muted-foreground">{step.body}</p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Reveal>

        <section aria-labelledby="promises-title" className="flex flex-col gap-5">
          <h2 id="promises-title" className="type-h2">
            {t.home.promisesTitle}
          </h2>
          <RevealGroup as="ul" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {t.home.promises.map((promise, index) => {
              const Icon = PROMISE_ICONS[index] ?? BadgeCheckIcon;
              return (
                <RevealItem as="li" key={promise.title} className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-sm">
                  <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-dawn/15">
                    <Icon className="size-5 text-foreground" />
                  </span>
                  <h3 className="font-semibold">{promise.title}</h3>
                  <p className="text-sm text-muted-foreground">{promise.body}</p>
                </RevealItem>
              );
            })}
          </RevealGroup>
        </section>

        <section aria-labelledby="help-title" className="dark">
          <Reveal className="flex flex-col items-start gap-6 rounded-xl bg-nav-deep px-6 py-10 text-foreground sm:px-10 md:flex-row md:items-center md:justify-between">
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
          </Reveal>
        </section>
      </div>
    </div>
  );
};
