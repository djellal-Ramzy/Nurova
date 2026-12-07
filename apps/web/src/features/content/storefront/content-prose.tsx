import type { ReactNode } from 'react';
import { Reveal } from '@/components/motion/reveal';
import { MarkdownBlocks } from '@/components/shared/markdown-view';
import type { Block } from '@/lib/markdown';
import { leadLine, type ProseSection } from './page-body';

type ContentProseProps = {
  lead: readonly Block[];
  sections: readonly ProseSection[];
  aside?: ReactNode;
};

/**
 * A prose page written in the back office, in the layout of the built-in
 * policies: headings on the start side, text on a readable measure. An
 * introduction too rich for the page band opens the column instead.
 */
export const ContentProse = ({ lead, sections, aside }: ContentProseProps): ReactNode => (
  <div className="mx-auto grid max-w-6xl gap-12 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_18rem] lg:py-16">
    <div className="flex max-w-[68ch] flex-col">
      {lead.length > 0 && leadLine(lead) === undefined ? (
        <Reveal className="pb-8">
          <MarkdownBlocks blocks={lead} className="text-muted-foreground" />
        </Reveal>
      ) : null}
      {sections.map((section, index) => (
        <Reveal
          as="section"
          // Titles may repeat; the position keeps keys unique.
          key={`${index}-${section.title}`}
          className="grid gap-3 border-t py-8 first:border-t-0 first:pt-0 md:grid-cols-[14rem_1fr] md:gap-8"
        >
          <h2 className="text-lg font-semibold">{section.title}</h2>
          <MarkdownBlocks blocks={section.blocks} className="text-muted-foreground" />
        </Reveal>
      ))}
    </div>
    {aside ? <aside className="lg:pt-1">{aside}</aside> : null}
  </div>
);
