import type { PublicCategoryNode, PublicProductCard } from '@nuvora/contracts';
import { ArrowRightIcon, ImageIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchCategories, fetchProducts } from '@/features/shop/catalog-api';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { ProductCard, productPath } from '@/features/shop/components/product-card';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { cn } from '@/lib/utils';
import { NovaMark } from './nova-mark';

const NEW_ARRIVALS_COUNT = 10;
const HERO_PRODUCTS_COUNT = 4;
const CATEGORY_TILES = 8;
/** Stagger between hero tiles, and how many load eagerly (the first row). */
const STAGGER_MS = 90;
const EAGER_TILES = 2;
const SKELETON_CARDS = 5;

type HomeSectionProps = { locale: Locale; t: Dictionary };

/**
 * The home page is the store's front door: it must render when the catalogue
 * API is down. Catalogue reads therefore degrade to "nothing to show", which
 * hides the section, instead of failing the page.
 */
const orEmpty = async <T,>(read: () => Promise<T[]>): Promise<T[]> => {
  try {
    return await read();
  } catch {
    return [];
  }
};

const newestProducts = (locale: Locale, pageSize: number): Promise<PublicProductCard[]> =>
  orEmpty(async () => (await fetchProducts({ locale, sort: 'newest', page: 1, pageSize })).items);

const SectionHeading = ({ id, title, href, action }: { id: string; title: string; href: string; action: string }): ReactNode => (
  <div className="flex items-baseline justify-between gap-4">
    <h2 id={id} className="type-h2">
      {title}
    </h2>
    <Link href={href} className="inline-flex items-center gap-1 text-sm font-semibold text-link hover:text-link-hover hover:underline">
      {action}
      <ArrowRightIcon aria-hidden className="size-4 rtl:rotate-180" />
    </Link>
  </div>
);

/* Hero showcase ---------------------------------------------------------- */

/**
 * The hero's picture side. It shows real products (the newest ones that have
 * a photo) on white tiles, so the hero never advertises something the store
 * does not sell. Four or more photographed products make a 2×2 grid; fewer
 * show the newest one large; none falls back to the brand mark.
 */
export const HeroShowcase = async ({ locale, t }: HomeSectionProps): Promise<ReactNode> => {
  const photographed = (await newestProducts(locale, NEW_ARRIVALS_COUNT)).filter((card) => card.image !== null);
  if (photographed.length === 0) return <NovaMark className="mx-auto w-full max-w-sm" />;

  const isGrid = photographed.length >= HERO_PRODUCTS_COUNT;
  const picks = photographed.slice(0, isGrid ? HERO_PRODUCTS_COUNT : 1);

  return (
    <figure className={cn('m-0', !isGrid && 'mx-auto max-w-md')}>
      <ul className={cn('grid gap-3 sm:gap-4', isGrid ? 'grid-cols-2' : 'grid-cols-1')}>
        {picks.map((card, index) => (
          <li
            key={card.slug}
            className="animate-in fade-in slide-in-from-bottom-4 fill-mode-both duration-700 motion-reduce:animate-none"
            style={{ animationDelay: `${index * STAGGER_MS}ms` }}
          >
            <Link
              href={productPath(locale, card.slug)}
              className="group relative block aspect-square overflow-hidden rounded-xl bg-white outline-offset-4 ring-1 ring-black/5"
            >
              {card.image ? (
                <CloudImage
                  src={card.image.urls.original}
                  alt={card.image.alt ?? card.title}
                  fill
                  priority={index < EAGER_TILES}
                  sizes={isGrid ? '(min-width: 1024px) 22vw, (min-width: 768px) 30vw, 45vw' : '(min-width: 768px) 448px, 90vw'}
                  className="object-contain p-4 transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
                />
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
      <figcaption className="mt-3 text-sm text-muted-foreground">{t.home.heroProducts}</figcaption>
    </figure>
  );
};

export const HeroShowcaseSkeleton = (): ReactNode => (
  <div className="grid grid-cols-2 gap-3 sm:gap-4" aria-hidden>
    {Array.from({ length: HERO_PRODUCTS_COUNT }, (_, index) => (
      <Skeleton key={index} className="aspect-square rounded-xl bg-white/10" />
    ))}
  </div>
);

/* Categories ------------------------------------------------------------- */

const CategoryTile = ({ category, locale }: { category: PublicCategoryNode; locale: Locale }): ReactNode => (
  <li>
    <Link
      href={localizePath(locale, `/shop/c/${encodeURIComponent(category.slug)}`)}
      className="group flex flex-col items-center gap-3 rounded-lg p-2 text-center outline-offset-2"
    >
      <span className="relative block aspect-square w-full overflow-hidden rounded-lg bg-muted">
        {category.imageUrl ? (
          <CloudImage
            src={category.imageUrl}
            alt=""
            fill
            sizes="(min-width: 1024px) 12vw, (min-width: 640px) 22vw, 40vw"
            className="object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
          />
        ) : (
          <span className="flex size-full items-center justify-center">
            <ImageIcon aria-hidden className="size-7 text-muted-foreground" />
          </span>
        )}
      </span>
      <span className="text-sm font-semibold group-hover:text-link-hover" lang={category.contentLocale} dir="auto">
        {category.name}
      </span>
    </Link>
  </li>
);

/** Top-level categories from the catalogue; the section disappears when there are none. */
export const HomeCategories = async ({ locale, t }: HomeSectionProps): Promise<ReactNode> => {
  const categories = (await orEmpty(() => fetchCategories(locale))).slice(0, CATEGORY_TILES);
  if (categories.length === 0) return null;

  return (
    <section aria-labelledby="home-categories" className="rounded-xl bg-card p-5 shadow-sm sm:p-7">
      <SectionHeading id="home-categories" title={t.home.categoriesTitle} href={localizePath(locale, '/shop')} action={t.home.viewAll} />
      <ul className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {categories.map((category) => (
          <CategoryTile key={category.slug} category={category} locale={locale} />
        ))}
      </ul>
    </section>
  );
};

/* New arrivals ----------------------------------------------------------- */

/** The newest published products, in a row that scrolls sideways on small screens. */
export const NewArrivals = async ({ locale, t }: HomeSectionProps): Promise<ReactNode> => {
  const cards = await newestProducts(locale, NEW_ARRIVALS_COUNT);
  if (cards.length === 0) return null;

  return (
    <section aria-labelledby="home-new" className="flex flex-col gap-5 rounded-xl bg-card p-5 shadow-sm sm:p-7">
      <SectionHeading id="home-new" title={t.home.newArrivalsTitle} href={localizePath(locale, '/shop')} action={t.home.viewAll} />
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-5">
        {cards.map((card) => (
          <li key={card.slug} className="flex w-44 shrink-0 snap-start sm:w-auto">
            <ProductCard card={card} locale={locale} t={t} sizes="(min-width: 1024px) 20vw, (min-width: 640px) 33vw, 176px" className="w-full" />
          </li>
        ))}
      </ul>
    </section>
  );
};

export const HomeSectionSkeleton = (): ReactNode => (
  <div className="flex flex-col gap-5" aria-hidden>
    <Skeleton className="h-8 w-48" />
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      {Array.from({ length: SKELETON_CARDS }, (_, index) => (
        <Skeleton key={index} className="aspect-[3/4] rounded-lg" />
      ))}
    </div>
  </div>
);
