import type { PublicProductDetail } from '@nuvora/contracts';
import { LOCALES, localizePath, type Locale } from '@/i18n/config';

const DESCRIPTION_LENGTH = 160;

export const productPathOf = (locale: Locale, slug: string): string => localizePath(locale, `/p/${encodeURIComponent(slug)}`);

const clip = (text: string): string => (text.length > DESCRIPTION_LENGTH ? `${text.slice(0, DESCRIPTION_LENGTH - 1)}…` : text);

/**
 * Title, description, canonical and hreflang (only the languages that
 * exist), Open Graph; a page shown with the Arabic fallback is not indexed.
 */
export const productMetadata = (product: PublicProductDetail, locale: Locale, siteUrl: string) => {
  const languages = Object.fromEntries(
    LOCALES.flatMap((other) => {
      const slug = product.alternates[other];
      return slug ? [[other, productPathOf(other, slug)]] : [];
    }),
  );
  // The language's own slug when it is translated; otherwise the Arabic one under this language.
  const canonical = productPathOf(locale, product.alternates[locale] ?? product.canonicalSlug);
  const description = clip(product.seoDescription ?? product.shortDescription ?? product.description ?? '');
  const image = product.media.find((media) => media.kind === 'image');
  return {
    title: product.seoTitle ?? product.title,
    description,
    alternates: { canonical, languages },
    ...(product.indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: {
      type: 'website' as const,
      url: new URL(canonical, siteUrl).toString(),
      title: product.seoTitle ?? product.title,
      description,
      ...(image ? { images: [{ url: image.urls.large, alt: image.alt ?? product.title }] } : {}),
    },
  };
};

const SCHEMA_IN_STOCK = 'https://schema.org/InStock';
const SCHEMA_OUT_OF_STOCK = 'https://schema.org/OutOfStock';

/** schema.org Product with its offer(s), for search results (prices in dinars). */
export const productJsonLd = (product: PublicProductDetail, url: string) => {
  const prices = product.variants.map((variant) => Number(variant.price));
  const availability = product.available ? SCHEMA_IN_STOCK : SCHEMA_OUT_OF_STOCK;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: product.shortDescription ?? product.description ?? undefined,
    sku: product.variants[0]?.sku,
    ...(product.brand ? { brand: { '@type': 'Brand', name: product.brand } } : {}),
    image: product.media.filter((media) => media.kind === 'image').map((media) => media.urls.large),
    offers:
      low === high
        ? { '@type': 'Offer', url, price: low.toFixed(2), priceCurrency: 'DZD', availability }
        : { '@type': 'AggregateOffer', url, lowPrice: low.toFixed(2), highPrice: high.toFixed(2), priceCurrency: 'DZD', offerCount: prices.length, availability },
  };
};

// "<" inside JSON placed in a <script>: escaped so the text can never close the tag. Matches the "<" of "</script>"; "abc" has none.
// https://regex101.com/?flavor=javascript&regex=%3C&flags=g&testString=%3C%2Fscript%3E%0Aabc
const LESS_THAN = /</g;

export const serializeJsonLd = (data: unknown): string => JSON.stringify(data).replace(LESS_THAN, String.raw`\u003c`);
