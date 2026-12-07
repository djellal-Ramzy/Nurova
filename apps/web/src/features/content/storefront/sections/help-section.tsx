import type { ReactNode } from 'react';
import { Reveal } from '@/components/motion/reveal';
import { buttonVariants } from '@/components/ui/button';
import { CtaLink } from './cta-link';
import type { SectionProps } from './section-types';

/** The dark "need help?" band that sends shoppers to the FAQ and contact pages. */
export const HelpSection = ({ section, locale, storeOpen, headingId }: SectionProps<'help_cta'>): ReactNode => (
  <section aria-labelledby={headingId} className="dark">
    <Reveal className="flex flex-col items-start gap-6 rounded-xl bg-nav-deep px-6 py-10 text-foreground sm:px-10 md:flex-row md:items-center md:justify-between">
      <div className="max-w-xl">
        <h2 id={headingId} className="type-h2">
          {section.title}
        </h2>
        <p className="mt-2 text-muted-foreground">{section.body}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <CtaLink cta={section.primaryCta} locale={locale} storeOpen={storeOpen} className={buttonVariants({ size: 'lg' })} />
        <CtaLink cta={section.secondaryCta} locale={locale} storeOpen={storeOpen} className={buttonVariants({ variant: 'outline', size: 'lg' })} />
      </div>
    </Reveal>
  </section>
);
