'use client';

import { MAX_CART_LINE_QUANTITY, type CartLine } from '@nuvora/contracts';
import { ImageIcon, MinusIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { STOREFRONT_FEATURES } from '@/config/capabilities';
import { productPathOf } from '@/features/product-page/metadata';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { localizePath } from '@/i18n/config';
import { fill, formatNumber, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { getCart, removeCartLine, setCartQuantity } from '../cart-client';
import { setCart, useCart } from '../cart-store';
import { canCheckout } from '../checkout-gate';

const IMAGE_SIZE = 80;

/** The cart: lines checked live by the API, quantities, removal, totals. */
export const CartScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.cart;
  const cart = useCart();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        setCart(await getCart(locale));
      } catch (error: unknown) {
        toast.error(errorMessage(error, t.errors));
      }
    };
    void load();
  }, [locale, t.errors]);

  const run = async (lineId: string, work: () => Promise<Parameters<typeof setCart>[0]>): Promise<void> => {
    setBusy(lineId);
    try {
      setCart(await work());
    } catch (error: unknown) {
      toast.error(errorMessage(error, t.errors));
    } finally {
      setBusy(null);
    }
  };

  if (!cart) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <span className="sr-only">{copy.loading}</span>
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 py-10">
        <p className="text-muted-foreground">{copy.empty}</p>
        <Link href={localizePath(locale, '/shop')} className={buttonVariants()}>{copy.continue}</Link>
      </div>
    );
  }

  const ready = canCheckout(cart);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <ul className="flex flex-col divide-y rounded-xl border">
        {cart.lines.map((line) => (
          <CartLineRow
            key={line.id}
            line={line}
            busy={busy === line.id}
            onQuantity={(quantity) => run(line.id, () => setCartQuantity(line.id, quantity, locale))}
            onRemove={() => run(line.id, () => removeCartLine(line.id, locale))}
          />
        ))}
      </ul>
      <aside className="flex h-fit flex-col gap-4 rounded-xl border bg-card p-5">
        <div className="flex items-baseline justify-between gap-2">
          <span>{copy.subtotal}</span>
          <span className="text-xl font-semibold tabular-nums">{formatPrice(locale, Number(cart.subtotal))}</span>
        </div>
        <p className="text-sm text-muted-foreground tabular-nums">{fill(copy.items, { count: formatNumber(locale, cart.itemCount) })}</p>
        {cart.hasIssues ? <p role="alert" className="text-sm text-destructive">{copy.fixIssues}</p> : null}
        {ready && STOREFRONT_FEATURES.checkout ? (
          <Link href={localizePath(locale, '/checkout')} className={buttonVariants({ size: 'lg' })}>{copy.checkout}</Link>
        ) : (
          <Button size="lg" disabled>{copy.checkout}</Button>
        )}
        {STOREFRONT_FEATURES.checkout ? null : <p className="text-xs text-muted-foreground">{copy.checkoutSoon}</p>}
        <p className="text-xs text-muted-foreground">{copy.lead}</p>
      </aside>
    </div>
  );
};

type CartLineRowProps = { line: CartLine; busy: boolean; onQuantity: (quantity: number) => void; onRemove: () => void };

const CartLineRow = ({ line, busy, onQuantity, onRemove }: CartLineRowProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.cart;
  const unavailable = line.issue === 'unavailable';
  return (
    <li className="flex gap-4 p-4" aria-busy={busy}>
      <Link href={productPathOf(locale, line.productSlug)} className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-muted outline outline-1 -outline-offset-1 outline-black/5">
        {line.image ? (
          <CloudImage src={line.image.urls.original} alt={line.image.alt ?? line.title} width={IMAGE_SIZE} height={IMAGE_SIZE} className="size-full object-cover" />
        ) : (
          <ImageIcon aria-hidden className="m-auto size-6 h-full text-muted-foreground" />
        )}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link href={productPathOf(locale, line.productSlug)} className="font-medium hover:underline" lang={line.contentLocale} dir={line.contentLocale === 'ar' ? 'rtl' : 'ltr'}>
          {line.title}
        </Link>
        {line.options.length > 0 ? <p className="text-sm text-muted-foreground">{line.options.map((option) => `${option.name}: ${option.value}`).join(' · ')}</p> : null}
        {line.unitPrice ? (
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm tabular-nums">
            <span>{formatPrice(locale, Number(line.unitPrice))}</span>
            {line.compareAtPrice && Number(line.compareAtPrice) > Number(line.unitPrice) ? (
              <s className="text-muted-foreground" aria-label={fill(t.checkout.summary.wasPrice, { price: formatPrice(locale, Number(line.compareAtPrice)) })}>
                {formatPrice(locale, Number(line.compareAtPrice))}
              </s>
            ) : null}
            {line.campaign ? <span className="text-xs font-medium text-success" dir="auto">{line.campaign.label}</span> : null}
          </p>
        ) : null}
        {line.issue ? <Badge variant={unavailable ? 'destructive' : 'secondary'} className="self-start">{unavailable ? copy.unavailable : copy.reduced}</Badge> : null}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {unavailable ? null : (
            <div className="flex items-center rounded-lg border" role="group" aria-label={copy.quantity}>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={copy.decrease} disabled={busy || line.quantity <= 1} onClick={() => onQuantity(line.quantity - 1)}>
                <MinusIcon />
              </Button>
              <output className="w-8 text-center text-sm tabular-nums">{formatNumber(locale, line.quantity)}</output>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={copy.increase} disabled={busy || line.quantity >= MAX_CART_LINE_QUANTITY} onClick={() => onQuantity(line.quantity + 1)}>
                <PlusIcon />
              </Button>
            </div>
          )}
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRemove}>
            <Trash2Icon data-icon="inline-start" />
            {copy.remove}
          </Button>
        </div>
      </div>
      <p className="shrink-0 font-semibold tabular-nums">{formatPrice(locale, Number(line.lineTotal))}</p>
    </li>
  );
};
