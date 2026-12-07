import type { ReactNode } from 'react';
import { SparkBadge } from '@/components/brand/spark-badge';
import { Reveal, WordReveal } from '@/components/motion/reveal';
import { buttonVariants } from '@/components/ui/button';
import { HomeHeroArt } from '@/features/storefront/components/home-hero-art';
import { cn } from '@/lib/utils';
import { CtaLink } from './cta-link';
import type { SectionProps } from './section-types';

/** Hero choreography (seconds): title words first, then the lead, then the actions. */
const TITLE_DELAY = 0.1;
const LEAD_DELAY = 0.45;
const ACTIONS_DELAY = 0.6;

type HeroSectionProps = SectionProps<'hero'> & {
  /** The next sections ride up over the band's lower edge, which needs room. */
  overlapped: boolean;
};

/** The full-bleed hero band on hero ink, with the dark tokens scoped to it. */
export const HeroSection = ({ section, locale, t, storeOpen, headingId, overlapped }: HeroSectionProps): ReactNode => (
  <section
    aria-labelledby={headingId}
    className="dark relative isolate flex flex-col overflow-hidden bg-linear-to-b from-hero-ink to-hero-ink-deep text-foreground"
  >
    <div
      className={cn(
        'relative z-10 mx-auto w-full max-w-7xl px-4 pt-12 sm:px-6 md:pt-20 lg:pt-24',
        overlapped ? 'md:pb-44 lg:pb-52' : 'md:pb-24 lg:pb-28',
      )}
    >
      <div className="flex max-w-xl flex-col items-start">
        {storeOpen ? null : (
          <Reveal immediate className="mb-6">
            <SparkBadge>{t.home.preOpening}</SparkBadge>
          </Reveal>
        )}
        {section.eyebrow ? (
          <Reveal as="p" immediate className="mb-4 text-sm font-semibold tracking-wide text-dawn">
            {section.eyebrow}
          </Reveal>
        ) : null}
        <h1
          id={headingId}
          className="max-w-[15ch] text-4xl leading-[1.12] font-semibold tracking-[-0.02em] text-balance drop-shadow-[0_2px_12px_rgba(13,27,41,0.6)] sm:type-display-l lg:type-display-xl"
        >
          <WordReveal text={section.title} delay={TITLE_DELAY} />
        </h1>
        <Reveal as="p" immediate delay={LEAD_DELAY} className="mt-6 max-w-lg type-body-l text-white/75">
          {section.lead}
        </Reveal>
        <Reveal immediate delay={ACTIONS_DELAY} className="mt-8 flex flex-wrap gap-3">
          <CtaLink cta={section.primaryCta} locale={locale} storeOpen={storeOpen} arrow className={buttonVariants({ size: 'lg' })} />
          <CtaLink
            cta={section.secondaryCta}
            locale={locale}
            storeOpen={storeOpen}
            className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'border-white/40 bg-white/5 backdrop-blur-sm hover:bg-white/10')}
          />
        </Reveal>
      </div>
    </div>
    <HomeHeroArt image={section.image} />
  </section>
);
