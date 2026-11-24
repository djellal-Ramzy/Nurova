import type { ReactNode } from 'react';

type ProseSection = { title: string; paragraphs: readonly string[] };

type ProseSectionsProps = { sections: readonly ProseSection[]; aside?: ReactNode };

/** Long-form content (policies, about): headings on the start side, text on a readable measure. */
export const ProseSections = ({ sections, aside }: ProseSectionsProps): ReactNode => (
  <div className="mx-auto grid max-w-6xl gap-12 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_18rem] lg:py-16">
    <div className="flex max-w-[68ch] flex-col">
      {sections.map((section) => (
        <section
          key={section.title}
          className="grid gap-3 border-t py-8 first:border-t-0 first:pt-0 md:grid-cols-[14rem_1fr] md:gap-8"
        >
          <h2 className="text-lg font-semibold">{section.title}</h2>
          <div className="flex flex-col gap-3 text-muted-foreground">
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </section>
      ))}
    </div>
    {aside ? <aside className="lg:pt-1">{aside}</aside> : null}
  </div>
);
