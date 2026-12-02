import { CheckCircle2Icon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { buttonVariants } from '@/components/ui/button';
import { isLocale, localizePath, DEFAULT_LOCALE } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';

type PlacedParams = {
  params: Promise<{ lang: string; number: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const generateMetadata = async ({ params }: Pick<PlacedParams, 'params'>): Promise<Metadata> => {
  const { lang } = await params;
  const t = getDictionary(isLocale(lang) ? lang : DEFAULT_LOCALE);
  return { title: t.checkout.placed.metaTitle, robots: { index: false, follow: false } };
};

/**
 * After an order: its number and what happens next. It shows nothing private
 * (no address, no phone): the order page (with the token cookie) arrives with
 * guest access.
 */
export default function OrderPlacedPage(props: PlacedParams): ReactNode {
  return (
    <Suspense fallback={<Skeleton className="mx-auto my-16 h-80 max-w-xl rounded-xl" />}>
      <OrderPlaced {...props} />
    </Suspense>
  );
}

const OrderPlaced = async ({ params, searchParams }: PlacedParams): Promise<ReactNode> => {
  const { lang, number } = await params;
  const locale = isLocale(lang) ? lang : DEFAULT_LOCALE;
  const copy = getDictionary(locale).checkout.placed;
  const query = await searchParams;
  const nextStepText = query.next === 'verify_phone' ? copy.verifyPhone : copy.awaitCall;

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-6 px-4 py-16 text-center sm:px-6">
      <CheckCircle2Icon aria-hidden className="size-14 text-success" />
      <h1 className="type-h1 text-balance">{copy.title}</h1>
      {query.duplicate === '1' ? <p className="text-muted-foreground">{copy.duplicate}</p> : null}
      <div className="flex flex-col gap-1 rounded-xl border bg-card px-6 py-4">
        <span className="text-sm text-muted-foreground">{copy.number}</span>
        <span className="font-heading text-2xl font-semibold tabular-nums" dir="ltr">{decodeURIComponent(number)}</span>
      </div>
      <p className="text-pretty">{nextStepText}</p>
      <p className="text-sm text-muted-foreground">{copy.cod}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href={localizePath(locale, `/orders/${number}`)} className={buttonVariants({ size: 'lg', variant: 'outline' })}>{copy.viewOrder}</Link>
        <Link href={localizePath(locale, '/shop')} className={buttonVariants({ size: 'lg' })}>{copy.continue}</Link>
      </div>
    </div>
  );
};
