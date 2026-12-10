import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { Countdown } from '@/components/shared/countdown';
import { fetchCampaign, fetchShopListing } from '@/features/shop/catalog-api';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { ShopSkeleton } from '@/features/shop/components/shop-skeleton';
import { ShopView } from '@/features/shop/components/shop-view';
import { parseShopParams, toCatalogQuery, toFacetsQuery, type RawSearchParams } from '@/features/shop/shop-params';
import { PageIntro, STORE_CANVAS } from '@/features/storefront/components/page-intro';
import { isLocale, localizePath, type Locale } from '@/i18n/config';
import { getDictionary, type Dictionary } from '@/i18n/dictionaries';

type OfferParams = { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<RawSearchParams> };

const resolve = async (params: OfferParams['params']): Promise<{ locale: Locale; slug: string }> => {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  return { locale: lang, slug: decodeURIComponent(slug) };
};

const offerPath = (slug: string): string => `/offers/${encodeURIComponent(slug)}`;

export const generateMetadata = async ({ params }: Pick<OfferParams, 'params'>): Promise<Metadata> => {
  const { locale, slug } = await resolve(params);
  const campaign = await fetchCampaign(slug, locale);
  if (!campaign) return {};
  return {
    title: campaign.title,
    alternates: {
      canonical: localizePath(locale, offerPath(slug)),
      languages: { ar: localizePath('ar', offerPath(slug)), fr: localizePath('fr', offerPath(slug)), en: localizePath('en', offerPath(slug)) },
    },
  };
};

/** A seasonal campaign: its banner, title and countdown, then the shop narrowed to what it covers. */
export default function OfferPage(props: OfferParams): ReactNode {
  return (
    <div className={STORE_CANVAS}>
      <Suspense fallback={<ShopSkeleton />}>
        <OfferContent {...props} />
      </Suspense>
    </div>
  );
}

const OfferContent = async ({ params, searchParams }: OfferParams): Promise<ReactNode> => {
  const { locale, slug } = await resolve(params);
  const [campaign, t] = await Promise.all([fetchCampaign(slug, locale), getDictionary(locale)]);
  if (!campaign) notFound();
  const banner = campaign.bannerUrl ? (
    <div className="relative mt-6 aspect-[3/1] overflow-hidden rounded-xl bg-muted">
      <CloudImage src={campaign.bannerUrl} alt="" fill priority sizes="(min-width: 1280px) 1280px, 100vw" className="object-cover" />
    </div>
  ) : null;
  return (
    <>
      <PageIntro title={campaign.title} overlap>
        {campaign.showCountdown ? <Countdown endsAt={campaign.endsAt} locale={locale} copy={t.shop} className="mt-4 inline-block rounded-md bg-deal px-3 py-1 text-sm font-semibold text-white" /> : null}
        {banner}
      </PageIntro>
      <OfferResults locale={locale} t={t} slug={slug} searchParams={searchParams} />
    </>
  );
};

const OfferResults = async ({ locale, t, slug, searchParams }: { locale: Locale; t: Dictionary; slug: string; searchParams: Promise<RawSearchParams> }): Promise<ReactNode> => {
  const query = parseShopParams(await searchParams);
  const { page, facets } = await fetchShopListing(toCatalogQuery(query, locale, undefined, slug), toFacetsQuery(query, locale, undefined, slug));
  // No category group: its links go to /shop/c/… and would leave the campaign.
  return <ShopView locale={locale} t={t} params={query} page={page} facets={facets} basePath={localizePath(locale, offerPath(slug))} showCategories={false} campaign={slug} />;
};
