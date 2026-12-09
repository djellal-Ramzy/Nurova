import type { PublicHome, PublicSection } from '@nuvora/contracts';
import { Suspense, type ReactNode } from 'react';
import { HomeCategories, HomeSectionSkeleton, NewArrivals } from '@/features/storefront/components/home-catalog';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { cn } from '@/lib/utils';
import { groupSections, needsHiddenHeading, sectionAnchor, visibleSections, type HomeBlock } from './home-layout';
import { BannerSection } from './sections/banner-section';
import { CampaignSpotlightSection } from './sections/campaign-spotlight-section';
import { CollectionsSection } from './sections/collections-section';
import { HeroSection } from './sections/hero-section';
import { HelpSection } from './sections/help-section';
import { PromisesSection } from './sections/promises-section';
import { ProductRailSection } from './sections/product-rail-section';
import type { SectionProps } from './sections/section-types';
import { StepsSection } from './sections/steps-section';

type RunKind = Exclude<PublicSection['kind'], 'hero'>;
type RunSectionProps<K extends RunKind> = SectionProps<K> & { overHero: boolean };
type Renderers = { [K in RunKind]: (props: RunSectionProps<K>) => ReactNode };

const RENDERERS: Renderers = {
  collections: CollectionsSection,
  categories: ({ section, locale, t, headingId }) => (
    <Suspense fallback={<div className="h-56 rounded-xl bg-card shadow-sm" />}>
      <HomeCategories locale={locale} t={t} title={section.title} headingId={headingId} />
    </Suspense>
  ),
  new_arrivals: ({ section, locale, t, headingId }) => (
    <Suspense fallback={<HomeSectionSkeleton />}>
      <NewArrivals locale={locale} t={t} title={section.title} headingId={headingId} count={section.count} />
    </Suspense>
  ),
  steps: StepsSection,
  promises: PromisesSection,
  help_cta: HelpSection,
  banner: BannerSection,
  campaign_spotlight: CampaignSpotlightSection,
  product_rail: ProductRailSection,
};

type PageContext = { locale: Locale; t: Dictionary; storeOpen: boolean };

/** The lookup loses the link between a kind and its props; the section's own kind restores it. */
const renderSection = (section: Exclude<PublicSection, { kind: 'hero' }>, context: PageContext, overHero: boolean): ReactNode => {
  const render = RENDERERS[section.kind] as (props: RunSectionProps<RunKind>) => ReactNode;
  return render({ section, ...context, overHero, headingId: `${sectionAnchor(section)}-title` } as RunSectionProps<RunKind>);
};

const HomeRun = ({ block, context }: { block: Extract<HomeBlock, { type: 'run' }>; context: PageContext }): ReactNode => (
  <div
    className={cn(
      'relative mx-auto flex max-w-7xl flex-col gap-10 px-4 sm:px-6 md:gap-14',
      block.overHero ? '-mt-16 md:-mt-32 lg:-mt-36' : 'pt-10 md:pt-14',
    )}
  >
    {block.sections.map((section, index) => (
      <div key={section.id} id={sectionAnchor(section)} className="scroll-mt-32">
        {section.kind === 'hero' ? null : renderSection(section, context, block.overHero && index === 0)}
      </div>
    ))}
  </div>
);

type ContentHomeProps = { home: PublicHome; locale: Locale; t: Dictionary; storeOpen: boolean };

/**
 * The home page as arranged in the content admin: full-bleed hero bands, and
 * the other sections in one column that rides over the hero's lower edge.
 * Catalogue sections wait for the store to open.
 */
export const ContentHome = ({ home, locale, t, storeOpen }: ContentHomeProps): ReactNode => {
  const sections = visibleSections(home.sections, storeOpen);
  const context = { locale, t, storeOpen };

  return (
    <div className="-mb-16 bg-surface-sunken pb-20">
      {needsHiddenHeading(sections) ? <h1 className="sr-only">{t.meta.title}</h1> : null}
      {groupSections(sections).map((block) =>
        block.type === 'hero' ? (
          <HeroSection key={block.section.id} section={block.section} {...context} headingId="hero-title" overlapped={block.overlapped} />
        ) : (
          <HomeRun key={block.sections[0]?.id} block={block} context={context} />
        ),
      )}
    </div>
  );
};

/** Whether the content home has anything left to show for this store state. */
export const hasContentHome = (home: PublicHome | null, storeOpen: boolean): home is PublicHome =>
  Boolean(home?.configured) && visibleSections(home?.sections ?? [], storeOpen).length > 0;
