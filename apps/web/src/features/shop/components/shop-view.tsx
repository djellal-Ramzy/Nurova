import type { PublicCategoryNode, PublicFilter, PublicProductsPage } from '@nuvora/contracts';
import { ArrowRightIcon, PackageSearchIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Reveal, RevealGroup, RevealItem } from '@/components/motion/reveal';
import { buttonVariants } from '@/components/ui/button';
import { OVER_BAND } from '@/features/storefront/components/page-intro';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatNumber } from '@/i18n/format';
import { cn } from '@/lib/utils';
import { shopSearch, type ShopParams } from '../shop-params';
import { ProductCard } from './product-card';
import { ShopFilters } from './shop-filters';

/** Cards above the fold load first (largest contentful paint). */
const PRIORITY_CARDS = 4;
/** A full grid staggers quickly so the last card is not left waiting. */
const GRID_STAGGER = 0.05;
/** The grid starts once the band's title is under way. */
const GRID_DELAY = 0.25;

export const categoryPath = (locale: Locale, slug: string): string => localizePath(locale, `/shop/c/${encodeURIComponent(slug)}`);

const CARD = 'rounded-xl bg-card shadow-sm ring-1 ring-black/5';

const categoryLinkClass = (active: boolean): string =>
  cn(
    'flex min-h-10 items-center rounded-lg px-3 text-sm transition-colors',
    active ? 'bg-primary-soft font-semibold text-primary-ink' : 'text-foreground hover:bg-muted',
  );

type ShopViewProps = {
  locale: Locale;
  t: Dictionary;
  params: ShopParams;
  page: PublicProductsPage;
  categories: readonly PublicCategoryNode[];
  attributeFilters: readonly PublicFilter[];
  /** The listing's own address (shop or a category), for pagination. */
  basePath: string;
  activeCategory?: string;
};

/**
 * The product grid with its filters, category list and pages, on the
 * homepage's canvas: two cards that slide over the page band. Rendered on the
 * server from the address.
 */
export const ShopView = ({ locale, t, params, page, categories, attributeFilters, basePath, activeCategory }: ShopViewProps): ReactNode => {
  const copy = t.shop;
  const pages = page.pageSize > 0 ? Math.max(1, Math.ceil(page.total / page.pageSize)) : 1;
  const isFiltered = shopSearch({ ...params, page: 1, sort: 'newest' }) !== '';
  const pageHref = (target: number): string => `${basePath}${shopSearch({ ...params, page: target })}`;

  return (
    <div className={cn('relative mx-auto grid max-w-7xl items-start gap-6 px-4 sm:px-6 lg:grid-cols-[17rem_minmax(0,1fr)]', OVER_BAND)}>
      <Reveal immediate as="div" className={cn(CARD, 'flex flex-col gap-8 p-5 lg:sticky lg:top-24')}>
        <aside aria-label={copy.filters} className="flex flex-col gap-8">
          <nav aria-label={copy.categories} className="flex flex-col gap-1">
            <h2 className="mb-2 text-sm font-semibold">{copy.categories}</h2>
            <Link href={localizePath(locale, '/shop')} aria-current={activeCategory ? undefined : 'page'} className={categoryLinkClass(!activeCategory)}>
              {copy.allProducts}
            </Link>
            {categories.map((category) => (
              <CategoryLink key={category.slug} node={category} locale={locale} active={activeCategory} depth={0} />
            ))}
          </nav>
          <ShopFilters params={params} attributeFilters={attributeFilters} />
        </aside>
      </Reveal>

      <section className={cn(CARD, 'flex min-w-0 flex-col gap-6 p-4 sm:p-6')} aria-live="polite">
        <p className="text-sm text-muted-foreground tabular-nums">
          {params.q ? `${fill(copy.searchResults, { q: params.q })} · ` : ''}
          {fill(copy.results, { count: formatNumber(locale, page.total) })}
        </p>
        {page.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-dawn/15">
              <PackageSearchIcon className="size-6 text-foreground" />
            </span>
            <p className="max-w-sm text-muted-foreground">{isFiltered ? copy.emptyFiltered : copy.empty}</p>
          </div>
        ) : null}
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
        {pages > 1 ? (
          <nav className="flex items-center justify-between gap-2 border-t pt-5 text-sm" aria-label={fill(copy.page, { page: params.page, pages })}>
            {params.page > 1 ? (
              <Link href={pageHref(params.page - 1)} rel="prev" className={buttonVariants({ variant: 'outline' })}>
                <ArrowRightIcon data-icon="inline-start" aria-hidden className="rotate-180 rtl:rotate-0" />
                {copy.previous}
              </Link>
            ) : (
              <span />
            )}
            <span className="tabular-nums text-muted-foreground">{fill(copy.page, { page: formatNumber(locale, params.page), pages: formatNumber(locale, pages) })}</span>
            {params.page < pages ? (
              <Link href={pageHref(params.page + 1)} rel="next" className={buttonVariants({ variant: 'outline' })}>
                {copy.next}
                <ArrowRightIcon data-icon="inline-end" aria-hidden className="rtl:rotate-180" />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </div>
  );
};

type CategoryLinkProps = { node: PublicCategoryNode; locale: Locale; active?: string; depth: number };

const CategoryLink = ({ node, locale, active, depth }: CategoryLinkProps): ReactNode => (
  <>
    <Link
      href={categoryPath(locale, node.slug)}
      aria-current={active === node.slug ? 'page' : undefined}
      className={categoryLinkClass(active === node.slug)}
      style={{ marginInlineStart: `${depth}rem` }}
      lang={node.contentLocale}
    >
      {node.name}
    </Link>
    {node.children.map((child) => (
      <CategoryLink key={child.slug} node={child} locale={locale} active={active} depth={depth + 1} />
    ))}
  </>
);
