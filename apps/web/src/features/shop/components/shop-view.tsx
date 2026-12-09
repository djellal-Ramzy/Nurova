import type { PublicFacets, PublicProductsPage } from '@nuvora/contracts';
import { PackageSearchIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Reveal, RevealGroup, RevealItem } from '@/components/motion/reveal';
import { buttonVariants } from '@/components/ui/button';
import { OVER_BAND } from '@/features/storefront/components/page-intro';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import type { ShopCopy } from '@/i18n/dictionaries/storefront/en';
import { fill, formatNumber } from '@/i18n/format';
import { cn } from '@/lib/utils';
import { clearAllHref, shopChips } from '../shop-chips';
import { emptyKind, listingTotal, type EmptyKind } from '../page-window';
import { shopSearch, type ShopParams } from '../shop-params';
import { FacetPanel, type CategoryLevel } from './facet-panel';
import { FilterSheet } from './filter-sheet';
import { ProductCard } from './product-card';
import { ShopChipsBar } from './shop-chips-bar';
import { ShopSearch, ShopSort } from './shop-filters';
import { ShopPagination } from './shop-pagination';

/** Cards above the fold load first (largest contentful paint). */
const PRIORITY_CARDS = 4;
/** A full grid staggers quickly so the last card is not left waiting. */
const GRID_STAGGER = 0.05;
/** The grid starts once the band's title is under way. */
const GRID_DELAY = 0.25;

const CARD = 'rounded-xl bg-card shadow-sm ring-1 ring-black/5';
const FIRST_PAGE = 1;

/** The line under the empty-grid icon, per reason. */
const EMPTY_MESSAGE: Readonly<Record<Exclude<EmptyKind, 'none'>, (copy: ShopCopy) => string>> = {
  past_end: (copy) => copy.pastLastPage,
  no_match: (copy) => copy.emptyFiltered,
  no_products: (copy) => copy.empty,
};

type ShopViewProps = {
  locale: Locale;
  t: Dictionary;
  params: ShopParams;
  page: PublicProductsPage;
  /** Filter counts for this address, from the same cache entry as the page. */
  facets: PublicFacets;
  /** The listing's own address (shop, a category or an offer), for chips and pages. */
  basePath: string;
  /** False on offer pages: a category link would leave the campaign. */
  showCategories: boolean;
  /** On a category page: the level above and the category's own name. */
  categoryLevel?: CategoryLevel;
  /** The listing's scope (a category's canonical slug or a campaign slug), for the phone sheet's staged total. */
  category?: string;
  campaign?: string;
};

/**
 * The product grid with its filter panel, chips and pages, on the homepage's
 * canvas: two cards that slide over the page band. Rendered on the server
 * from the address.
 */
export const ShopView = ({ locale, t, params, page, facets, basePath, showCategories, categoryLevel, category, campaign }: ShopViewProps): ReactNode => {
  const copy = t.shop;
  const total = listingTotal(page.items.length, page.total, facets.total);
  const pages = page.pageSize > 0 ? Math.max(1, Math.ceil(total / page.pageSize)) : 1;
  const pageHref = (target: number): string => `${basePath}${shopSearch({ ...params, page: target })}`;
  const chips = shopChips(params, facets, basePath, { locale, inStock: copy.inStock, onSale: copy.onSale, priceUnder: copy.priceUnder, priceFrom: copy.priceFrom, priceBetween: copy.priceBetween });
  const clearHref = clearAllHref(params, basePath);
  const empty = emptyKind(page.items.length, total, chips.length > 0);

  return (
    <div className={cn('relative mx-auto grid max-w-7xl items-start gap-6 px-4 sm:px-6 lg:grid-cols-[17rem_minmax(0,1fr)]', OVER_BAND)}>
      {/* Below lg the panel lives in the phone sheet, opened from the result line. */}
      <Reveal immediate as="div" className={cn(CARD, 'hidden flex-col gap-8 p-5 lg:sticky lg:top-24 lg:flex')}>
        <aside aria-label={copy.filters} className="flex flex-col gap-8">
          {/* Keyed by the query so removing the search chip empties the box. */}
          <ShopSearch key={params.q} params={params} />
          <FacetPanel params={params} facets={facets} basePath={basePath} showCategories={showCategories} categoryLevel={categoryLevel} />
        </aside>
      </Reveal>

      <section className={cn(CARD, 'flex min-w-0 flex-col gap-6 p-4 sm:p-6')} aria-live="polite">
        <div className="flex flex-col gap-4">
          <div className="lg:hidden">
            <ShopSearch key={params.q} params={params} />
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm text-muted-foreground tabular-nums">
              {params.q ? `${fill(copy.searchResults, { q: params.q })} · ` : ''}
              {fill(copy.results, { count: formatNumber(locale, total) })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="lg:hidden">
                <FilterSheet
                  params={params}
                  facets={facets}
                  basePath={basePath}
                  showCategories={showCategories}
                  categoryLevel={categoryLevel}
                  category={category}
                  campaign={campaign}
                />
              </div>
              <ShopSort params={params} />
            </div>
          </div>
          <ShopChipsBar chips={chips} clearHref={clearHref} copy={copy} />
        </div>
        {empty === 'none' ? null : (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-dawn/15">
              <PackageSearchIcon className="size-6 text-foreground" />
            </span>
            <p className="max-w-sm text-muted-foreground">{EMPTY_MESSAGE[empty](copy)}</p>
            {empty === 'past_end' ? (
              <Link href={pageHref(FIRST_PAGE)} scroll={false} className={cn(buttonVariants({ variant: 'outline' }), 'min-h-11')}>
                {copy.firstPage}
              </Link>
            ) : null}
            {empty === 'no_match' ? (
              <Link href={clearHref} scroll={false} className={cn(buttonVariants({ variant: 'outline' }), 'min-h-11')}>
                {copy.clearAll}
              </Link>
            ) : null}
          </div>
        )}
        {/* Keyed by the address so every new page or filter replays the entrance. */}
        <RevealGroup
          key={`${basePath}${shopSearch(params)}`}
          as="ul"
          immediate
          delay={GRID_DELAY}
          stagger={GRID_STAGGER}
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4"
        >
          {page.items.map((card, index) => (
            <RevealItem as="li" key={card.slug} className="flex">
              <ProductCard card={card} locale={locale} t={t} priority={index < PRIORITY_CARDS} className="w-full" />
            </RevealItem>
          ))}
        </RevealGroup>
        <ShopPagination page={params.page} pages={pages} pageHref={pageHref} locale={locale} copy={copy} />
      </section>
    </div>
  );
};
