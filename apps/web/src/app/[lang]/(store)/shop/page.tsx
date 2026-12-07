import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { fetchCategories, fetchProducts } from '@/features/shop/catalog-api';
import { ShopSkeleton } from '@/features/shop/components/shop-skeleton';
import { ShopView } from '@/features/shop/components/shop-view';
import { parseShopParams, toCatalogQuery, type RawSearchParams } from '@/features/shop/shop-params';
import { PageIntro, STORE_CANVAS } from '@/features/storefront/components/page-intro';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

type ShopPageProps = LocaleParams & { searchParams: Promise<RawSearchParams> };

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { locale, t } = await resolveI18n(props);
  return {
    title: t.shop.title,
    description: t.shop.lead,
    alternates: {
      canonical: localizePath(locale, '/shop'),
      languages: { ar: localizePath('ar', '/shop'), fr: localizePath('fr', '/shop'), en: localizePath('en', '/shop') },
    },
  };
};

/** The catalogue: rendered on the server from the address, so every filtered page can be shared. */
export default async function ShopPage(props: ShopPageProps): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return (
    <div className={STORE_CANVAS}>
      <PageIntro title={t.shop.title} lead={t.shop.lead} overlap />
      <Suspense fallback={<ShopSkeleton />}>
        <ShopResults locale={locale} t={t} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

const ShopResults = async ({ locale, t, searchParams }: { locale: Locale; t: Dictionary; searchParams: Promise<RawSearchParams> }): Promise<ReactNode> => {
  const params = parseShopParams(await searchParams);
  const [page, categories] = await Promise.all([fetchProducts(toCatalogQuery(params, locale)), fetchCategories(locale)]);
  return <ShopView locale={locale} t={t} params={params} page={page} categories={categories} attributeFilters={[]} basePath={localizePath(locale, '/shop')} />;
};
