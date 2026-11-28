import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { CheckoutScreen } from '@/features/checkout/components/checkout-screen';
import { parseBuyNow, type BuyNow, type SummaryItem } from '@/features/checkout/model';
import { fetchProduct } from '@/features/shop/catalog-api';
import type { Locale } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

type CheckoutParams = LocaleParams & { searchParams: Promise<Record<string, string | string[] | undefined>> };

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  // Personal and transactional: never indexed.
  return { title: t.checkout.title, robots: { index: false, follow: false } };
};

/** Buy Now: the product line, named as on its page; null when the product or variant cannot be bought. */
const buyNowItemOf = async (buyNow: BuyNow, locale: Locale): Promise<SummaryItem | null> => {
  const product = await fetchProduct(buyNow.productSlug, locale);
  const variant = product?.variants.find((candidate) => candidate.id === buyNow.variantId);
  if (!product || !variant?.available) return null;
  const detail = product.variants.length > 1 ? variant.title : null;
  return { variantId: variant.id, title: product.title, detail, contentLocale: product.contentLocale };
};

/** Checkout: the cart (default) or a single product (Buy Now, from ?product=&variant=&qty=). Cash on delivery. */
export default async function CheckoutPage(props: CheckoutParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="type-h1">{t.checkout.title}</h1>
        <p className="text-muted-foreground text-pretty">{t.checkout.lead}</p>
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <CheckoutContent {...props} />
      </Suspense>
    </div>
  );
}

/** Reads the query (Buy Now) inside the Suspense boundary, so the page shell renders without waiting. */
const CheckoutContent = async (props: CheckoutParams): Promise<ReactNode> => {
  const { locale } = await resolveI18n(props);
  const buyNow = parseBuyNow(await props.searchParams);
  const buyNowItem = buyNow ? await buyNowItemOf(buyNow, locale) : null;
  return <CheckoutScreen buyNow={buyNow} buyNowItem={buyNowItem} />;
};
