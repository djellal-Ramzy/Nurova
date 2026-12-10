import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { HomeSectionSkeleton, ProductRow, productsFor } from '@/features/storefront/components/home-catalog';
import { railQuery, seeAllHref } from '../merchandising';
import type { SectionProps } from './section-types';

const RailRow = async ({ section, locale, t, headingId }: SectionProps<'product_rail'>): Promise<ReactNode> => {
  const query = railQuery(section, locale);
  if (query === null) return null;
  const cards = await productsFor(query);
  return <ProductRow cards={cards} locale={locale} t={t} title={section.title} headingId={headingId} href={seeAllHref(section, locale)} action={t.home.viewAll} />;
};

/** Best sellers, deals, one category or hand-picked products, in the same row as new arrivals. */
export const ProductRailSection = (props: SectionProps<'product_rail'>): ReactNode => (
  <Suspense fallback={<HomeSectionSkeleton />}>
    <RailRow {...props} />
  </Suspense>
);
