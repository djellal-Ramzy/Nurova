import type { CSSProperties, ReactNode } from 'react';
import { DrawLine } from '@/components/motion/draw-line';
import { Reveal, RevealGroup, RevealItem } from '@/components/motion/reveal';
import type { SectionProps } from './section-types';

/** Let the card settle before its items start. */
const STEPS_DELAY = 0.15;
/** The connector starts drawing as the first numbers land. */
const LINE_DELAY = 0.3;
/** Matches gap-6 and size-10: the line runs from the first number's centre to the last one's. */
const GAP = '1.5rem';
const DOT_RADIUS = '1.25rem';

/**
 * Inline-end inset that stops the connector at the last number: one column's
 * width minus the dot radius, with n columns sharing n - 1 gaps.
 */
const connectorStyle = (count: number): CSSProperties => ({
  insetInlineStart: DOT_RADIUS,
  insetInlineEnd: `calc((100% - ${count - 1} * ${GAP}) / ${count} - ${DOT_RADIUS})`,
});

/** The numbered "how it works" steps, one row on large screens joined by a drawn line. */
export const StepsSection = ({ section, headingId }: SectionProps<'steps'>): ReactNode => {
  const count = section.items.length;
  const columns = { '--steps-cols': `repeat(${count}, minmax(0, 1fr))` } as CSSProperties;

  return (
    <Reveal as="section" className="rounded-xl bg-card p-5 shadow-sm sm:p-8" aria-labelledby={headingId}>
      <h2 id={headingId} className="max-w-xl type-h2">
        {section.title}
      </h2>
      <div className="relative mt-6">
        {count > 1 ? (
          <DrawLine delay={LINE_DELAY} className="absolute top-5 hidden h-0.5 -translate-y-1/2 text-border lg:block" style={connectorStyle(count)} />
        ) : null}
        <RevealGroup as="ol" delay={STEPS_DELAY} style={columns} className="relative grid gap-6 sm:grid-cols-2 lg:grid-cols-(--steps-cols)">
          {section.items.map((step, index) => (
            <RevealItem as="li" key={`${step.title}-${index}`} className="flex flex-col gap-3">
              <span
                aria-hidden
                className="tabular flex size-10 items-center justify-center rounded-full bg-action font-heading text-sm font-semibold text-on-action ring-4 ring-card"
              >
                {index + 1}
              </span>
              <h3 className="text-base font-semibold">{step.title}</h3>
              <p className="text-sm text-muted-foreground">{step.body}</p>
            </RevealItem>
          ))}
        </RevealGroup>
      </div>
    </Reveal>
  );
};
