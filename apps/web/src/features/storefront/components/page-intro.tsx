import type { ReactNode } from 'react';
import { Reveal, WordReveal } from '@/components/motion/reveal';
import { cn } from '@/lib/utils';

type PageIntroProps = {
  title: string;
  lead?: string;
  /** Above the title, e.g. breadcrumbs. */
  before?: ReactNode;
  children?: ReactNode;
  /** Leave room under the band for the page's first card to slide over it (see STORE_CANVAS). */
  overlap?: boolean;
};

/** The words start once the band itself has painted. */
const TITLE_DELAY = 0.05;
const LEAD_DELAY = 0.3;
const CHILDREN_DELAY = 0.4;

/**
 * The page background of the homepage and of the inner pages whose content
 * sits on cards: the grey canvas, pulled under the footer's top margin.
 */
export const STORE_CANVAS = '-mb-16 bg-surface-sunken pb-20';

/** Pulls the first block of a STORE_CANVAS page up over an overlapping PageIntro. */
export const OVER_BAND = '-mt-16 md:-mt-20';

/**
 * Opening band of an inner storefront page, in the homepage's hero-ink: one
 * heading whose words rise in, a lead, and two soft glows of the brand colours
 * on the end side. Dark tokens are scoped to the band.
 */
export const PageIntro = ({ title, lead, before, children, overlap = false }: PageIntroProps): ReactNode => (
  <header className="dark relative isolate overflow-hidden bg-linear-to-b from-hero-ink to-hero-ink-deep text-foreground">
    {/* Small and faint on phones, where a large warm glow would muddy the whole band. */}
    <span aria-hidden className="pointer-events-none absolute -end-20 -top-20 -z-10 size-48 rounded-full bg-dawn/15 blur-3xl md:-end-24 md:-top-24 md:size-80 md:bg-dawn/20" />
    <span aria-hidden className="pointer-events-none absolute end-1/4 -bottom-32 -z-10 hidden size-72 rounded-full bg-primary/20 blur-3xl md:block" />
    <div className={cn('mx-auto max-w-7xl px-4 pt-10 sm:px-6 sm:pt-14', overlap ? 'pb-24 md:pb-28' : 'pb-10 sm:pb-14')}>
      {before ? (
        <Reveal immediate className="mb-6">
          {before}
        </Reveal>
      ) : null}
      <h1 className="max-w-3xl type-h1 text-balance sm:type-display-l">
        <WordReveal text={title} delay={TITLE_DELAY} />
      </h1>
      {lead ? (
        <Reveal as="p" immediate delay={LEAD_DELAY} className="mt-4 max-w-2xl text-lg text-white/75">
          {lead}
        </Reveal>
      ) : null}
      {children ? (
        <Reveal immediate delay={CHILDREN_DELAY}>
          {children}
        </Reveal>
      ) : null}
    </div>
  </header>
);
