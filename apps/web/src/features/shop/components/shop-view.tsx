import type { PublicCategoryNode, PublicFilter, PublicProductsPage } from '@nuvora/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatNumber } from '@/i18n/format';
import { cn } from '@/lib/utils';
import { shopSearch, type ShopParams } from '../shop-params';
import { ProductCard } from './product-card';
import { ShopFilters } from './shop-filters';

/** Cards above the fold load first (largest contentful paint). */
const PRIORITY_CARDS = 4;

export const categoryPath = (locale: Locale, slug: string): string => localizePath(locale, `/shop/c/${encodeURIComponent(slug)}`);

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

/** The product grid with its filters, category list and pages: rendered on the server from the address. */
export const ShopView = ({ locale, t, params, page, categories, attributeFilters, basePath, activeCategory }: ShopViewProps): ReactNode => {
  const copy = t.shop;
  const pages = page.pageSize > 0 ? Math.max(1, Math.ceil(page.total / page.pageSize)) : 1;
  const isFiltered = shopSearch({ ...params, page: 1, sort: 'newest' }) !== '';
  const pageHref = (target: number): string => `${basePath}${shopSearch({ ...params, page: target })}`;

  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-8" aria-label={copy.filters}>
        <nav aria-label={copy.categories} className="flex flex-col gap-1 text-sm">
          <h2 className="mb-1 font-medium">{copy.categories}</h2>
          <Link href={localizePath(locale, '/shop')} aria-current={activeCategory ? undefined : 'page'} className={cn('rounded-md px-2 py-1 hover:bg-muted', activeCategory ? '' : 'bg-muted font-medium')}>
            {copy.allProducts}
          </Link>
          {categories.map((category) => (
            <CategoryLink key={category.slug} node={category} locale={locale} active={activeCategory} depth={0} />
          ))}
        </nav>
        <ShopFilters params={params} attributeFilters={attributeFilters} />
      </aside>
      <section className="flex flex-col gap-6" aria-live="polite">
        <p className="text-sm text-muted-foreground tabular-nums">
          {params.q ? `${fill(copy.searchResults, { q: params.q })} · ` : ''}
          {fill(copy.results, { count: formatNumber(locale, page.total) })}
        </p>
        {page.items.length === 0 ? <p className="py-16 text-center text-muted-foreground">{isFiltered ? copy.emptyFiltered : copy.empty}</p> : null}
        <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4">
          {page.items.map((card, index) => (
            <li key={card.slug}>
              <ProductCard card={card} locale={locale} t={t} priority={index < PRIORITY_CARDS} />
            </li>
          ))}
        </ul>
        {pages > 1 ? (
          <nav className="flex items-center justify-between gap-2 text-sm" aria-label={fill(copy.page, { page: params.page, pages })}>
            {params.page > 1 ? (
              <Link href={pageHref(params.page - 1)} rel="prev" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{copy.previous}</Link>
            ) : (
              <span />
            )}
            <span className="tabular-nums text-muted-foreground">{fill(copy.page, { page: formatNumber(locale, params.page), pages: formatNumber(locale, pages) })}</span>
            {params.page < pages ? (
              <Link href={pageHref(params.page + 1)} rel="next" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{copy.next}</Link>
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
      className={cn('rounded-md px-2 py-1 hover:bg-muted', active === node.slug ? 'bg-muted font-medium' : '')}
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
