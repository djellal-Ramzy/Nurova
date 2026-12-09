import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { fetchCategory, fetchShopListing } from '@/features/shop/catalog-api';
import { categoryPath } from '@/features/shop/components/shop-links';
import { ShopSkeleton } from '@/features/shop/components/shop-skeleton';
import { ShopView } from '@/features/shop/components/shop-view';
import { parseShopParams, shopSearch, toCatalogQuery, toFacetsQuery, type RawSearchParams } from '@/features/shop/shop-params';
import { PageIntro, STORE_CANVAS } from '@/features/storefront/components/page-intro';
import { isLocale, localizePath, LOCALES, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { getDictionary } from '@/i18n/dictionaries';

type CategoryParams = { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<RawSearchParams> };

/** From the end of the breadcrumbs: the category itself is last, its parent just before. */
const PARENT_CRUMB = -2;

const resolve = async (params: CategoryParams['params']): Promise<{ locale: Locale; slug: string }> => {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  return { locale: lang, slug: decodeURIComponent(slug) };
};

export const generateMetadata = async ({ params }: Pick<CategoryParams, 'params'>): Promise<Metadata> => {
  const { locale, slug } = await resolve(params);
  const category = await fetchCategory(slug, locale);
  if (!category) return {};
  const languages = Object.fromEntries(LOCALES.flatMap((other) => (category.alternates[other] ? [[other, categoryPath(other, category.alternates[other] ?? '')]] : [])));
  return {
    title: category.seoTitle ?? category.name,
    description: category.seoDescription ?? category.description ?? undefined,
    alternates: { canonical: categoryPath(locale, category.canonicalSlug), languages },
    // A page shown in Arabic inside another language is not indexed there.
    robots: category.indexable ? undefined : { index: false, follow: true },
  };
};

/** One category and its sub-categories' products, with the category's own filters. */
export default function CategoryPage(props: CategoryParams): ReactNode {
  return (
    <div className={STORE_CANVAS}>
      <Suspense
        fallback={
          <>
            <div aria-hidden className="h-56 bg-linear-to-b from-hero-ink to-hero-ink-deep sm:h-64" />
            <ShopSkeleton />
          </>
        }
      >
        <CategoryContent {...props} />
      </Suspense>
    </div>
  );
}

const CategoryContent = async ({ params, searchParams }: CategoryParams): Promise<ReactNode> => {
  const { locale, slug } = await resolve(params);
  const t: Dictionary = getDictionary(locale);
  const category = await fetchCategory(slug, locale);
  if (!category) notFound();
  const query = parseShopParams(await searchParams);
  // A slug of another language moves to this language's own address.
  if (category.canonicalSlug !== slug) permanentRedirect(`${categoryPath(locale, category.canonicalSlug)}${shopSearch(query)}`);
  const { page, facets } = await fetchShopListing(toCatalogQuery(query, locale, category.canonicalSlug), toFacetsQuery(query, locale, category.canonicalSlug));
  const parent = category.breadcrumbs.at(PARENT_CRUMB);
  return (
    <>
      <PageIntro title={category.name} lead={category.description ?? undefined} overlap />
      <ShopView
        locale={locale}
        t={t}
        params={query}
        page={page}
        facets={facets}
        basePath={categoryPath(locale, category.canonicalSlug)}
        showCategories
        category={category.canonicalSlug}
        categoryLevel={{
          upPath: parent ? categoryPath(locale, parent.slug) : localizePath(locale, '/shop'),
          upLabel: parent ? parent.name : t.shop.allProducts,
          current: category.name,
        }}
      />
    </>
  );
};
