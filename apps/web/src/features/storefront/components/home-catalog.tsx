import type { PublicCategoryNode, PublicProductCard } from '@nuvora/contracts';
import { ArrowRightIcon, ImageIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Reveal, RevealGroup, RevealItem } from '@/components/motion/reveal';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchCategories, fetchProducts, type QueryValue } from '@/features/shop/catalog-api';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { ProductCard } from '@/features/shop/components/product-card';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { NEW_ARRIVALS_PATH, rowLayout } from '@/features/content/storefront/merchandising';

const NEW_ARRIVALS_COUNT = 10;
const CATEGORY_TILES = 8;
/** The collection tiles start once the hero copy is under way. */
const COLLECTIONS_DELAY = 0.35;
/** Long rows stagger faster so the last item is not left waiting. */
const CATEGORY_STAGGER = 0.05;
const PRODUCT_STAGGER = 0.06;
/** The nova spark from the brand mark (viewBox 36 5 16 16). */
export const SPARK_PATH = 'M44 5Q44 13 52 13Q44 13 44 21Q44 13 36 13Q44 13 44 5Z';
const SKELETON_CARDS = 5;

type HomeSectionProps = { locale: Locale; t: Dictionary };

/** Content-managed homes pass their own heading and an id unique on the page. */
type CatalogSectionProps = HomeSectionProps & { title?: string; headingId?: string };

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

/** The heading with its "see all" link; a section with nowhere to send the shopper passes no href. */
/** The "see all" link of a section: a 44px-tall hit area with an arrow that follows the reading direction. */
export const SeeAllLink = ({ href, action }: { href: string; action: string }): ReactNode => (
  <Link href={href} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-link hover:text-link-hover hover:underline">
    {action}
    <ArrowRightIcon aria-hidden className="size-4 rtl:rotate-180" />
  </Link>
);

export const SectionHeading = ({ id, title, href, action }: { id: string; title: string; href: string | null; action: string }): ReactNode => (
  <div className="flex items-center justify-between gap-4">
    <h2 id={id} className="type-h2">
      {title}
    </h2>
    {href ? <SeeAllLink href={href} action={action} /> : null}
  </div>
);

/* Collections ----------------------------------------------------------- */

/** Category tiles beside the "whole shop" tile, so the row fills four columns. */
const COLLECTION_CATEGORIES = 3;
const TILE_SIZES = '(min-width: 1024px) 25vw, 50vw';
const ZOOM_ON_HOVER = 'object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none';

export const tileClass =
  'group flex h-full flex-col overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-black/5 outline-offset-4 transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0';

/** The glowing nova spark on dawn that marks the "whole shop" tile. */
export const SparkTileArt = (): ReactNode => (
  <span className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-dawn">
    <span aria-hidden className="absolute size-2/3 rounded-full bg-[#ffd21f]/40 blur-2xl" />
    <svg viewBox="36 5 16 16" aria-hidden className="relative size-1/3 text-[#ffd21f] drop-shadow-[0_6px_18px_rgba(199,81,31,0.45)] transition-transform duration-500 group-hover:scale-110 group-hover:rotate-12 motion-reduce:transition-none">
      <path d={SPARK_PATH} fill="currentColor" />
    </svg>
  </span>
);

/** A tile's picture from the catalogue, or a quiet placeholder while it has none. */
export const PhotoTileArt = ({ src }: { src: string | null }): ReactNode => (
  <span className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted">
    {src ? <CloudImage src={src} alt="" fill sizes={TILE_SIZES} className={ZOOM_ON_HOVER} /> : <ImageIcon aria-hidden className="size-8 text-muted-foreground" />}
  </span>
);

const TileArrow = (): ReactNode => (
  <ArrowRightIcon aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
);

/**
 * The tiles that overlap the hero when the homepage is not managed from
 * content: the first top-level categories of the catalogue, then the whole shop.
 */
export const HomeCollections = async ({ locale, t }: HomeSectionProps): Promise<ReactNode> => {
  const categories = (await orEmpty(() => fetchCategories(locale))).slice(0, COLLECTION_CATEGORIES);

  return (
    <section aria-labelledby="home-collections">
      <h2 id="home-collections" className="sr-only">
        {t.home.collectionsTitle}
      </h2>
      <RevealGroup as="ul" immediate delay={COLLECTIONS_DELAY} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {categories.map((category) => (
          <RevealItem as="li" key={category.slug}>
            <Link href={localizePath(locale, `/shop/c/${encodeURIComponent(category.slug)}`)} className={tileClass}>
              <PhotoTileArt src={category.imageUrl} />
              <span className="flex items-center justify-between gap-2 px-4 py-3.5 font-semibold">
                <span lang={category.contentLocale} dir="auto">
                  {category.name}
                </span>
                <TileArrow />
              </span>
            </Link>
          </RevealItem>
        ))}
        <RevealItem as="li">
          <Link href={localizePath(locale, '/shop')} className={tileClass}>
            <SparkTileArt />
            <span className="flex flex-col gap-0.5 px-4 py-3.5">
              <span className="font-semibold">{t.home.collections.all}</span>
              <span className="text-xs font-medium text-dawn-ink">{t.home.collections.allNote}</span>
            </span>
          </Link>
        </RevealItem>
      </RevealGroup>
    </section>
  );
};

export const HomeCollectionsSkeleton = (): ReactNode => (
  <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-hidden>
    {Array.from({ length: COLLECTION_CATEGORIES + 1 }, (_, index) => (
      <Skeleton key={index} className="aspect-[4/3.9] rounded-xl bg-card shadow-sm" />
    ))}
  </div>
);

/* Categories ------------------------------------------------------------- */

const CategoryTile = ({ category, locale }: { category: PublicCategoryNode; locale: Locale }): ReactNode => (
  <RevealItem as="li">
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
  </RevealItem>
);

/** Top-level categories from the catalogue; the section disappears when there are none. */
export const HomeCategories = async ({ locale, t, title = t.home.categoriesTitle, headingId = 'home-categories' }: CatalogSectionProps): Promise<ReactNode> => {
  const categories = (await orEmpty(() => fetchCategories(locale))).slice(0, CATEGORY_TILES);
  if (categories.length === 0) return null;

  return (
    <Reveal as="section" aria-labelledby={headingId} className="rounded-xl bg-card p-5 shadow-sm sm:p-7">
      <SectionHeading id={headingId} title={title} href={localizePath(locale, '/shop')} action={t.home.viewAll} />
      <RevealGroup as="ul" stagger={CATEGORY_STAGGER} className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {categories.map((category) => (
          <CategoryTile key={category.slug} category={category} locale={locale} />
        ))}
      </RevealGroup>
    </Reveal>
  );
};

/* New arrivals ----------------------------------------------------------- */

const CARD_SIZES = '(min-width: 1024px) 20vw, (min-width: 640px) 33vw, 176px';
const ROW_CLASS =
  '-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-5';
/** Few products: the same columns as the row, left to right, with no empty slots and nothing to scroll. */
const GRID_CLASS = 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5';
const ROW_ITEM_CLASS = 'flex w-44 shrink-0 snap-start sm:w-auto';

type ProductRowProps = {
  cards: readonly PublicProductCard[];
  locale: Locale;
  t: Dictionary;
  title: string;
  headingId: string;
  href: string | null;
  action: string;
};

/** The products themselves: a sideways row from four products, a plain grid below that. */
export const ProductList = ({ cards, locale, t }: Pick<ProductRowProps, 'cards' | 'locale' | 't'>): ReactNode => {
  const layout = rowLayout(cards.length);
  if (layout === 'hidden') return null;

  return (
    <RevealGroup as="ul" stagger={PRODUCT_STAGGER} className={layout === 'row' ? ROW_CLASS : GRID_CLASS}>
      {cards.map((card) => (
        <RevealItem as="li" key={card.slug} className={layout === 'row' ? ROW_ITEM_CLASS : 'flex'}>
          <ProductCard card={card} locale={locale} t={t} sizes={CARD_SIZES} className="w-full" />
        </RevealItem>
      ))}
    </RevealGroup>
  );
};

/** A titled card with its products. */
export const ProductRow = ({ cards, locale, t, title, headingId, href, action }: ProductRowProps): ReactNode => {
  if (rowLayout(cards.length) === 'hidden') return null;

  return (
    <Reveal as="section" aria-labelledby={headingId} className="flex flex-col gap-5 rounded-xl bg-card p-5 shadow-sm sm:p-7">
      <SectionHeading id={headingId} title={title} href={href} action={action} />
      <ProductList cards={cards} locale={locale} t={t} />
    </Reveal>
  );
};

/** The newest published products. */
export const NewArrivals = async ({
  locale,
  t,
  title = t.home.newArrivalsTitle,
  headingId = 'home-new',
  count = NEW_ARRIVALS_COUNT,
}: CatalogSectionProps & { count?: number }): Promise<ReactNode> => {
  const cards = await newestProducts(locale, count);
  return <ProductRow cards={cards} locale={locale} t={t} title={title} headingId={headingId} href={localizePath(locale, NEW_ARRIVALS_PATH)} action={t.home.viewAll} />;
};

/** Products for a section; the home page degrades to an empty list when the catalogue is down. */
export const productsFor = (query: Record<string, QueryValue>): Promise<PublicProductCard[]> => orEmpty(async () => (await fetchProducts(query)).items);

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
