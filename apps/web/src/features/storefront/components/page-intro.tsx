import type { ReactNode } from 'react';

type PageIntroProps = { title: string; lead: string; children?: ReactNode };

/** Opening block of an inner storefront page: one heading, one lead paragraph. */
export const PageIntro = ({ title, lead, children }: PageIntroProps): ReactNode => (
  <header className="border-b bg-card">
    <div className="mx-auto max-w-6xl px-4 pb-10 pt-12 sm:px-6 sm:pb-14 sm:pt-16">
      <h1 className="max-w-3xl type-h1 sm:type-display-l">{title}</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{lead}</p>
      {children}
    </div>
  </header>
);
