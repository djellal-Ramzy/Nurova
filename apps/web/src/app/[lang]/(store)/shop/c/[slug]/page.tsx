import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchCategories, fetchCategory, fetchProducts } from '@/features/shop/catalog-api';
import { categoryPath, ShopView } from '@/features/shop/components/shop-view';
import { parseShopParams, shopSearch, toCatalogQuery, type RawSearchParams } from '@/features/shop/shop-params';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { isLocale, LOCALES, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { getDictionary } from '@/i18n/dictionaries';

type CategoryParams = { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<RawSearchParams> };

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
    <Suspense fallback={<Skeleton className="mx-auto my-10 h-[70vh] max-w-6xl rounded-xl" />}>
      <CategoryContent {...props} />
    </Suspense>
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
  const [page, categories] = await Promise.all([fetchProducts(toCatalogQuery(query, locale, category.canonicalSlug)), fetchCategories(locale)]);
  return (
    <>
      <PageIntro title={category.name} lead={category.description ?? ''} />
      <ShopView
        locale={locale}
        t={t}
        params={query}
        page={page}
        categories={categories}
        attributeFilters={category.filters}
        basePath={categoryPath(locale, category.canonicalSlug)}
        activeCategory={category.canonicalSlug}
      />
    </>
  );
};
