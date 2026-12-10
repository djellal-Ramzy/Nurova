import type { ReactNode } from 'react';
import { RevealGroup, RevealItem } from '@/components/motion/reveal';
import { PROMISE_ICON_COMPONENTS } from '../../promise-icons';
import type { SectionProps } from './section-types';

export const PromisesSection = ({ section, headingId }: SectionProps<'promises'>): ReactNode => (
  <section aria-labelledby={headingId} className="flex flex-col gap-5">
    <h2 id={headingId} className="type-h2">
      {section.title}
    </h2>
    <RevealGroup as="ul" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {section.items.map((promise, index) => {
        const Icon = PROMISE_ICON_COMPONENTS[promise.icon];
        return (
          <RevealItem as="li" key={`${promise.title}-${index}`} className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-sm">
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
);
