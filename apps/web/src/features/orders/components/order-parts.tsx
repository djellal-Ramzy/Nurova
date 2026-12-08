'use client';

import type { OrderStatus, OrderTimelineEntry, OrderTrackingView } from '@nuvora/contracts';
import { CircleCheckIcon, CircleIcon, ExternalLinkIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { fill, formatDateTime, formatNumber, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { orderStatusLabel, shipmentStatusLabel } from '../model';

const CLOSED_STATUSES: readonly OrderStatus[] = ['cancelled', 'returned', 'failed_delivery'];

export const OrderStatusBadge = ({ status }: { status: OrderStatus }): ReactNode => {
  const { t } = useI18n();
  const tone = CLOSED_STATUSES.includes(status) ? 'destructive' : 'secondary';
  return <Badge variant={status === 'delivered' ? 'default' : tone}>{orderStatusLabel(t.orderPage, status)}</Badge>;
};

/** The dates the order reached each status, newest last. */
export const StatusTimeline = ({ entries }: { entries: readonly OrderTimelineEntry[] }): ReactNode => {
  const { locale, t } = useI18n();
  return (
    <section className="flex flex-col gap-3" aria-labelledby="order-timeline">
      <h2 id="order-timeline" className="font-semibold">{t.orderPage.timeline}</h2>
      <ol className="flex flex-col gap-3 border-s ps-4">
        {entries.map((entry, index) => {
          const current = index === entries.length - 1;
          const Icon = current ? CircleCheckIcon : CircleIcon;
          return (
            <li key={`${entry.status}-${entry.at}`} className="relative flex flex-col">
              <Icon aria-hidden className={cn('absolute -start-[1.4rem] top-0.5 size-3.5 bg-background', current ? 'text-primary' : 'text-muted-foreground')} />
              <span className={cn('text-sm', current ? 'font-medium' : 'text-muted-foreground')}>{orderStatusLabel(t.orderPage, entry.status)}</span>
              <time dateTime={entry.at} className="text-xs text-muted-foreground tabular-nums">{formatDateTime(locale, entry.at)}</time>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

type Line = { title: string; variantTitle: string | null; quantity: number; lineTotal: string };
type Totals = { subtotal?: string; discountTotal?: string; discounts?: readonly { label: string; amount: string }[]; shippingFee: string; total: string; codAmount: string };

/** Items and the server's totals. Product titles keep their own language. */
export const ItemsAndTotals = ({ items, totals }: { items: readonly Line[]; totals: Totals }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.orderPage;
  const discount = Number(totals.discountTotal ?? '0');
  return (
    <section className="flex flex-col gap-3" aria-labelledby="order-items">
      <h2 id="order-items" className="font-semibold">{copy.items}</h2>
      <ul className="flex flex-col divide-y rounded-xl border">
        {items.map((item, index) => (
          <li key={`${item.title}-${index}`} className="flex items-start justify-between gap-3 p-3 text-sm">
            <span className="min-w-0">
              <span className="block font-medium" dir="auto">{item.title}</span>
              {item.variantTitle && item.variantTitle !== 'Default' ? <span className="block text-muted-foreground" dir="auto">{item.variantTitle}</span> : null}
              <span className="block text-muted-foreground tabular-nums">{fill(copy.quantity, { count: formatNumber(locale, item.quantity) })}</span>
            </span>
            <span className="shrink-0 tabular-nums">{formatPrice(locale, Number(item.lineTotal))}</span>
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-1.5 text-sm">
        {totals.subtotal ? (
          <div className="flex justify-between gap-2">
            <dt>{copy.subtotal}</dt>
            <dd className="tabular-nums">{formatPrice(locale, Number(totals.subtotal))}</dd>
          </div>
        ) : null}
        {/* Each discount by its name when the order lists them; otherwise the one total. */}
        {totals.discounts && totals.discounts.length > 0
          ? totals.discounts.map((line) => (
              <div key={line.label} className="flex justify-between gap-2 text-success">
                <dt dir="auto">{line.label}</dt>
                <dd className="tabular-nums">−{formatPrice(locale, Number(line.amount))}</dd>
              </div>
            ))
          : null}
        {discount > 0 && !(totals.discounts && totals.discounts.length > 0) ? (
          <div className="flex justify-between gap-2 text-success">
            <dt>{copy.discount}</dt>
            <dd className="tabular-nums">−{formatPrice(locale, discount)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-2">
          <dt>{copy.shipping}</dt>
          <dd className="tabular-nums">{formatPrice(locale, Number(totals.shippingFee))}</dd>
        </div>
        <div className="flex justify-between gap-2 border-t pt-2 text-base font-semibold">
          <dt>{copy.total}</dt>
          <dd className="tabular-nums">{formatPrice(locale, Number(totals.total))}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">{fill(copy.cod, { amount: formatPrice(locale, Number(totals.codAmount)) })}</p>
    </section>
  );
};

/** The parcel at the carrier: name, tracking number and link, and its normalized events. */
export const ParcelPanel = ({ shipment }: { shipment: OrderTrackingView['shipment'] }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.orderPage.parcel;
  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4" aria-labelledby="order-parcel">
      <h2 id="order-parcel" className="font-semibold">{copy.title}</h2>
      {shipment ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium">{shipment.carrierName}</span>
            <Badge variant="secondary">{shipmentStatusLabel(t.orderPage, shipment.status)}</Badge>
          </div>
          {shipment.trackingNumber ? (
            <p className="text-sm">
              {copy.trackingNumber}: <span dir="ltr" className="font-mono">{shipment.trackingNumber}</span>
            </p>
          ) : null}
          {shipment.trackingUrl ? (
            <a href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 self-start text-sm text-primary underline-offset-4 hover:underline">
              {copy.trackOnCarrier}
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </a>
          ) : null}
          {shipment.events.length > 0 ? (
            <ol className="flex flex-col gap-2 border-s ps-4 text-sm">
              {shipment.events.map((event) => (
                <li key={`${event.status}-${event.at}`} className="flex flex-col">
                  <span>{shipmentStatusLabel(t.orderPage, event.status)}{event.location ? ` — ${event.location}` : ''}</span>
                  <time dateTime={event.at} className="text-xs text-muted-foreground tabular-nums">{formatDateTime(locale, event.at)}</time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">{copy.noEvents}</p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{copy.none}</p>
      )}
    </section>
  );
};
