import type { PublicProductCard, PublicProductDetail } from '@nuvora/contracts';
import { ArrowRightIcon, ChevronRightIcon, TruckIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { Reveal, RevealGroup, RevealItem } from '@/components/motion/reveal';
import { MarkdownView } from '@/components/shared/markdown-view';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { siteConfig } from '@/config/site';
import { ProductExperience } from '@/features/product-page/components/product-experience';
import { RecentlyViewed } from '@/features/product-page/components/recently-viewed';
import { productJsonLd, productMetadata, productPathOf, serializeJsonLd } from '@/features/product-page/metadata';
import { fetchProduct } from '@/features/shop/catalog-api';
import { ProductCard } from '@/features/shop/components/product-card';
import { categoryPath } from '@/features/shop/components/shop-links';
import type { RawSearchParams } from '@/features/shop/shop-params';
import { isLocale, localizePath, type Locale } from '@/i18n/config';
import { getDictionary, type Dictionary } from '@/i18n/dictionaries';
import { OVER_BAND, STORE_CANVAS } from '@/features/storefront/components/page-intro';
import { cn } from '@/lib/utils';

const CARD = 'rounded-xl bg-card shadow-sm ring-1 ring-black/5';
const CRUMB = 'rounded-sm hover:text-white hover:underline';
/** Related products enter quickly one after another. */
const RELATED_STAGGER = 0.06;
/** Prices travel as decimal strings with two places, like the API's own cards. */
const PRICE_DECIMALS = 2;

type ProductParams = { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<RawSearchParams> };

const resolve = async (params: ProductParams['params']): Promise<{ locale: Locale; slug: string }> => {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  return { locale: lang, slug: decodeURIComponent(slug) };
};

export const generateMetadata = async ({ params }: Pick<ProductParams, 'params'>): Promise<Metadata> => {
  const { locale, slug } = await resolve(params);
  const product = await fetchProduct(slug, locale);
  return product ? productMetadata(product, locale, siteConfig.url) : {};
};

/** The product page: rendered on the server; the selection, gallery and cart run in the browser. */
export default function ProductPage(props: ProductParams): ReactNode {
  return (
    <Suspense
      fallback={
        <div aria-hidden className={STORE_CANVAS}>
          <div className="h-36 bg-linear-to-b from-hero-ink to-hero-ink-deep md:h-40" />
          <div className={cn('relative mx-auto max-w-7xl px-4 sm:px-6', OVER_BAND)}>
            <Skeleton className="h-[70vh] rounded-xl bg-card shadow-sm" />
          </div>
        </div>
      }
    >
      <ProductContent {...props} />
    </Suspense>
  );
}

const cardOf = (product: PublicProductDetail): PublicProductCard => {
  const prices = product.variants.map((variant) => Number(variant.price));
  const image = product.media.find((media) => media.kind === 'image') ?? null;
  return {
    slug: product.canonicalSlug,
    title: product.title,
    contentLocale: product.contentLocale,
    priceMin: Math.min(...prices).toFixed(PRICE_DECIMALS),
    priceMax: Math.max(...prices).toFixed(PRICE_DECIMALS),
    compareAtPrice: null,
    sale: product.sale,
    available: product.available,
    image,
  };
};

const ProductContent = async ({ params, searchParams }: ProductParams): Promise<ReactNode> => {
  const { locale, slug } = await resolve(params);
  const t: Dictionary = getDictionary(locale);
  const product = await fetchProduct(slug, locale);
  if (!product) notFound();
  const own = product.alternates[locale] ?? product.canonicalSlug;
  const query = await searchParams;
  const variant = typeof query.variant === 'string' ? query.variant : null;
  // Another language's slug moves to this language's own address (or the Arabic one when untranslated).
  if (own !== slug) permanentRedirect(`${productPathOf(locale, own)}${variant ? `?variant=${encodeURIComponent(variant)}` : ''}`);
  const contentDir = product.contentLocale === 'ar' ? 'rtl' : 'ltr';
  const url = new URL(productPathOf(locale, own), siteConfig.url).toString();

  return (
    <div className={STORE_CANVAS}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(productJsonLd(product, url)) }} />
      {/* A slim hero-ink band carrying the breadcrumbs; the product card slides over it. */}
      <div className="dark relative isolate overflow-hidden bg-linear-to-b from-hero-ink to-hero-ink-deep text-foreground">
        <span aria-hidden className="pointer-events-none absolute -end-24 -top-24 -z-10 size-72 rounded-full bg-dawn/20 blur-3xl" />
        <nav aria-label={t.shop.breadcrumbs} className="mx-auto max-w-7xl px-4 pt-6 pb-24 text-sm sm:px-6 md:pb-28">
          <ol className="flex flex-wrap items-center gap-1 text-white/70">
            <li><Link href={localizePath(locale, '/')} className={CRUMB}>{t.shop.home}</Link></li>
            <li aria-hidden><ChevronRightIcon className="size-3.5 rtl:rotate-180" /></li>
            <li><Link href={localizePath(locale, '/shop')} className={CRUMB}>{t.shop.title}</Link></li>
            {product.breadcrumbs.map((crumb) => (
              <li key={crumb.slug} className="flex items-center gap-1">
                <ChevronRightIcon aria-hidden className="size-3.5 rtl:rotate-180" />
                <Link href={categoryPath(locale, crumb.slug)} className={CRUMB}>{crumb.name}</Link>
              </li>
            ))}
          </ol>
        </nav>
      </div>

      <div className={cn('relative mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 sm:px-6 md:gap-10 md:pb-0', OVER_BAND)}>
        {/* Not wrapped in Reveal: a transform or filter here would unpin the phone's fixed buy bar inside. */}
        <div className={cn(CARD, 'p-4 sm:p-8')}>
          <ProductExperience product={product} initialVariantId={variant} />
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-6">
            {product.description ? (
              <Reveal as="section" className={cn(CARD, 'flex flex-col gap-4 p-5 sm:p-7')}>
                <h2 className="type-h3">{t.product.description}</h2>
                <div lang={product.contentLocale} dir={contentDir}>
                  <MarkdownView source={product.description} />
                </div>
              </Reveal>
            ) : null}
            {product.specifications.length > 0 ? (
              <Reveal as="section" className={cn(CARD, 'flex flex-col gap-4 p-5 sm:p-7')}>
                <h2 className="type-h3">{t.product.specifications}</h2>
                <dl className="divide-y overflow-hidden rounded-lg bg-surface-sunken/60">
                  {product.specifications.map((spec) => (
                    <div key={spec.code} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4 px-4 py-3 text-sm">
                      <dt className="text-muted-foreground">{spec.label}</dt>
                      <dd>{specValue(spec, t, locale)}</dd>
                    </div>
                  ))}
                </dl>
              </Reveal>
            ) : null}
          </div>
          {/* The homepage's help card: the deep navy band with dark tokens. */}
          <Reveal className="dark lg:sticky lg:top-24">
            <aside className="flex flex-col gap-3 rounded-xl bg-nav-deep p-6 text-foreground">
              <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-dawn/20">
                <TruckIcon className="size-5" />
              </span>
              <h2 className="text-lg font-semibold">{t.product.deliveryTitle}</h2>
              <p className="text-sm text-muted-foreground">{t.product.deliveryBody}</p>
              <Link href={localizePath(locale, '/delivery-returns')} className={cn(buttonVariants({ variant: 'outline' }), 'mt-1 self-start')}>
                {t.product.deliveryLink}
                <ArrowRightIcon data-icon="inline-end" aria-hidden className="rtl:rotate-180" />
              </Link>
            </aside>
          </Reveal>
        </div>

        {product.related.length > 0 ? (
          <Reveal as="section" className={cn(CARD, 'flex flex-col gap-5 p-5 sm:p-7')}>
            <h2 className="type-h2">{t.product.related}</h2>
            <RevealGroup as="ul" stagger={RELATED_STAGGER} className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              {product.related.map((card) => (
                <RevealItem as="li" key={card.slug} className="flex">
                  <ProductCard card={card} locale={locale} t={t} className="w-full" />
                </RevealItem>
              ))}
            </RevealGroup>
          </Reveal>
        ) : null}

        <RecentlyViewed current={cardOf(product)} />
      </div>
    </div>
  );
};

const specValue = (spec: PublicProductDetail['specifications'][number], t: Dictionary, locale: Locale): string => {
  if (spec.kind === 'boolean') return spec.boolean ? t.product.yes : t.product.no;
  if (spec.kind === 'number') return [spec.number, spec.unit].filter(Boolean).join(' ');
  if (spec.kind === 'select' || spec.kind === 'multiselect') return new Intl.ListFormat(locale, { type: 'unit' }).format(spec.options);
  return spec.text ?? '';
};
