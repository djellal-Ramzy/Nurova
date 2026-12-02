import type { PublicProductCard, PublicProductDetail } from '@nuvora/contracts';
import { ChevronRightIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { MarkdownView } from '@/components/shared/markdown-view';
import { Skeleton } from '@/components/ui/skeleton';
import { siteConfig } from '@/config/site';
import { ProductExperience } from '@/features/product-page/components/product-experience';
import { RecentlyViewed } from '@/features/product-page/components/recently-viewed';
import { productJsonLd, productMetadata, productPathOf, serializeJsonLd } from '@/features/product-page/metadata';
import { fetchProduct } from '@/features/shop/catalog-api';
import { ProductCard } from '@/features/shop/components/product-card';
import { categoryPath } from '@/features/shop/components/shop-view';
import type { RawSearchParams } from '@/features/shop/shop-params';
import { isLocale, localizePath, type Locale } from '@/i18n/config';
import { getDictionary, type Dictionary } from '@/i18n/dictionaries';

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
    <Suspense fallback={<Skeleton className="mx-auto my-10 h-[80vh] max-w-6xl rounded-2xl" />}>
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
    priceMin: Math.min(...prices).toFixed(2),
    priceMax: Math.max(...prices).toFixed(2),
    compareAtPrice: null,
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
    <div className="mx-auto flex max-w-7xl flex-col gap-14 px-4 pb-28 pt-6 sm:px-6 md:pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(productJsonLd(product, url)) }} />
      <nav aria-label={t.shop.breadcrumbs} className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1">
          <li><Link href={localizePath(locale, '/')} className="text-link hover:text-link-hover hover:underline">{t.shop.home}</Link></li>
          <li aria-hidden><ChevronRightIcon className="size-3.5 rtl:rotate-180" /></li>
          <li><Link href={localizePath(locale, '/shop')} className="text-link hover:text-link-hover hover:underline">{t.shop.title}</Link></li>
          {product.breadcrumbs.map((crumb) => (
            <li key={crumb.slug} className="flex items-center gap-1">
              <ChevronRightIcon aria-hidden className="size-3.5 rtl:rotate-180" />
              <Link href={categoryPath(locale, crumb.slug)} className="text-link hover:text-link-hover hover:underline">{crumb.name}</Link>
            </li>
          ))}
        </ol>
      </nav>

      <ProductExperience product={product} initialVariantId={variant} />

      <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-10">
          {product.description ? (
            <section className="flex flex-col gap-4">
              <h2 className="type-h3">{t.product.description}</h2>
              <div lang={product.contentLocale} dir={contentDir}>
                <MarkdownView source={product.description} />
              </div>
            </section>
          ) : null}
          {product.specifications.length > 0 ? (
            <section className="flex flex-col gap-4">
              <h2 className="type-h3">{t.product.specifications}</h2>
              <dl className="divide-y rounded-xl border">
                {product.specifications.map((spec) => (
                  <div key={spec.code} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4 px-4 py-3 text-sm">
                    <dt className="text-muted-foreground">{spec.label}</dt>
                    <dd>{specValue(spec, t, locale)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </div>
        <aside className="flex h-fit flex-col gap-2 rounded-xl border bg-card p-5 text-sm">
          <h2 className="font-semibold">{t.product.deliveryTitle}</h2>
          <p className="text-muted-foreground">{t.product.deliveryBody}</p>
          <Link href={localizePath(locale, '/delivery-returns')} className="font-medium underline underline-offset-4">{t.product.deliveryLink}</Link>
        </aside>
      </div>

      {product.related.length > 0 ? (
        <section className="flex flex-col gap-4">
          <h2 className="type-h3">{t.product.related}</h2>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-4">
            {product.related.map((card) => (
              <li key={card.slug}>
                <ProductCard card={card} locale={locale} t={t} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <RecentlyViewed current={cardOf(product)} />
    </div>
  );
};

const specValue = (spec: PublicProductDetail['specifications'][number], t: Dictionary, locale: Locale): string => {
  if (spec.kind === 'boolean') return spec.boolean ? t.product.yes : t.product.no;
  if (spec.kind === 'number') return [spec.number, spec.unit].filter(Boolean).join(' ');
  if (spec.kind === 'select' || spec.kind === 'multiselect') return new Intl.ListFormat(locale, { type: 'unit' }).format(spec.options);
  return spec.text ?? '';
};
