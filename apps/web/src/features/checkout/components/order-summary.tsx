'use client';

import type { CheckoutQuote } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { fill, formatNumber, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import type { SummaryItem } from '../model';

type OrderSummaryProps = {
  items: readonly SummaryItem[];
  /** Quantities as ordered (the quote has them too once it is known). */
  quantities: Readonly<Record<string, number>>;
  quote: CheckoutQuote | null;
  updating: boolean;
  /** The discount code field, shown between the lines and the totals. */
  coupon?: ReactNode;
  children?: ReactNode;
};

const contentDir = (contentLocale: string): 'rtl' | 'ltr' => (contentLocale === 'ar' ? 'rtl' : 'ltr');

/** The lines and the server's totals; nothing here is computed in the browser. */
export const OrderSummary = ({ items, quantities, quote, updating, coupon, children }: OrderSummaryProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.checkout.summary;
  const lineOf = (variantId: string) => quote?.lines.find((line) => line.variantId === variantId) ?? null;
  const discount = quote ? Number(quote.discountTotal) : 0;
  const shippingText = (known: CheckoutQuote): string => (known.delivery.freeShipping ? t.checkout.delivery.free : formatPrice(locale, Number(known.shippingFee)));

  return (
    <aside className="flex h-fit flex-col gap-4 rounded-xl border bg-card p-5 lg:sticky lg:top-24" aria-busy={updating}>
      <h2 className="text-lg font-semibold">{copy.title}</h2>
      <ul className="flex flex-col gap-3">
        {items.map((item) => {
          const line = lineOf(item.variantId);
          return (
            <li key={item.variantId} className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block font-medium" lang={item.contentLocale} dir={contentDir(item.contentLocale)}>{item.title}</span>
                {item.detail ? <span className="block text-muted-foreground" lang={item.contentLocale} dir={contentDir(item.contentLocale)}>{item.detail}</span> : null}
                <span className="block text-muted-foreground tabular-nums">{fill(copy.quantity, { count: formatNumber(locale, line?.quantity ?? quantities[item.variantId] ?? 1) })}</span>
                {line?.tier ? <span className="block text-xs text-success">{fill(copy.tier, { count: formatNumber(locale, line.tier.minQty) })}</span> : null}
                {line?.campaign ? (
                  <span className="flex flex-wrap items-baseline gap-x-2 text-xs">
                    <span className="font-medium text-success" dir="auto">{line.campaign.label}</span>
                    <s className="text-muted-foreground tabular-nums" aria-label={fill(copy.wasPrice, { price: formatPrice(locale, Number(line.basePrice)) })}>
                      {formatPrice(locale, Number(line.basePrice))}
                    </s>
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 tabular-nums">{line ? formatPrice(locale, Number(line.lineTotal)) : '—'}</span>
            </li>
          );
        })}
      </ul>
      {coupon ? <div className="border-t pt-4">{coupon}</div> : null}
      <dl className="flex flex-col gap-2 border-t pt-4 text-sm">
        <div className="flex justify-between gap-2">
          <dt>{copy.subtotal}</dt>
          <dd className="tabular-nums">{quote ? formatPrice(locale, Number(quote.subtotal)) : '—'}</dd>
        </div>
        {quote && discount > 0 ? (
          <div className="flex flex-col gap-0.5">
            <div className="flex justify-between gap-2 text-success">
              <dt className="min-w-0">
                <span dir="auto">{quote.discount?.label ?? copy.discount}</span>
                {quote.discount?.code ? <span className="text-xs text-muted-foreground"> · {fill(copy.discountCode, { code: quote.discount.code })}</span> : null}
              </dt>
              <dd className="tabular-nums">−{formatPrice(locale, discount)}</dd>
            </div>
            {quote.discount?.conditional ? <p className="text-xs text-muted-foreground">{copy.conditional}</p> : null}
          </div>
        ) : null}
        <div className="flex justify-between gap-2">
          <dt>{copy.shipping}</dt>
          <dd className="text-end tabular-nums">{quote ? shippingText(quote) : <span className="text-muted-foreground">{copy.shippingPending}</span>}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 border-t pt-3">
          <dt className="font-medium">{copy.total}</dt>
          <dd className="text-xl font-semibold tabular-nums">{quote ? formatPrice(locale, Number(quote.total)) : '—'}</dd>
        </div>
      </dl>
      {updating ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Spinner aria-hidden role="presentation" className="size-3" />
          {copy.updating}
        </p>
      ) : null}
      {children}
    </aside>
  );
};
