'use client';

import { MAX_CART_LINE_QUANTITY, type PublicProductDetail } from '@nuvora/contracts';
import { MinusIcon, PlusIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Countdown } from '@/components/shared/countdown';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { STOREFRONT_FEATURES } from '@/config/capabilities';
import { addToCart } from '@/features/cart/cart-client';
import { setCart } from '@/features/cart/cart-store';
import { buyNowPath } from '@/features/checkout/model';
import { localizePath } from '@/i18n/config';
import { fill, formatNumber, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { cartLine, choose, initialSelection, resolveVariant, valueState, type Selection } from '../variant-selection';
import { ProductGallery } from './product-gallery';

const PERCENT = 100;

type ProductExperienceProps = { product: PublicProductDetail; initialVariantId: string | null };

/** Gallery and purchase share the selection: the chosen variant drives the image, price, stock and address. */
export const ProductExperience = ({ product, initialVariantId }: ProductExperienceProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.product;
  const router = useRouter();
  const [selection, setSelection] = useState<Selection>(() => initialSelection(product, initialVariantId));
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const variant = resolveVariant(product, selection);
  const contentDir = product.contentLocale === 'ar' ? 'rtl' : 'ltr';

  const select = (index: number, valueId: string): void => {
    const next = choose(product, selection, index, valueId);
    setSelection(next);
    const chosen = resolveVariant(product, next);
    if (!chosen) return;
    // Shareable address of the variant, without a server round trip.
    const url = new URL(window.location.href);
    url.searchParams.set('variant', chosen.id);
    window.history.replaceState(null, '', url);
  };

  const add = async (): Promise<void> => {
    if (!variant) return;
    setAdding(true);
    try {
      setCart(await addToCart(cartLine(variant, quantity), locale));
      toast.success(copy.added, { action: { label: copy.viewCart, onClick: () => router.push(localizePath(locale, '/cart')) } });
    } catch (error: unknown) {
      toast.error(errorMessage(error, t.errors));
    } finally {
      setAdding(false);
    }
  };

  /** Straight to checkout with this variant and quantity; the cart is left as it is. */
  const buyNow = (): void => {
    if (!variant) return;
    router.push(localizePath(locale, buyNowPath({ productSlug: product.canonicalSlug, variantId: variant.id, quantity })));
  };

  // The API prices a campaign on the cheapest variant; other variants show their own price, checked again in the cart.
  const cheapest = Math.min(...product.variants.map((entry) => Number(entry.price)));
  const sale = product.sale && variant && Number(variant.price) === cheapest ? product.sale : null;
  const price = sale ? Number(sale.price) : variant ? Number(variant.price) : null;
  const compareAt = sale ? Number(sale.listPrice) : variant?.compareAtPrice ? Number(variant.compareAtPrice) : null;
  const discount = sale ? sale.percent : price !== null && compareAt !== null && compareAt > price ? Math.round(((compareAt - price) / compareAt) * PERCENT) : null;
  const endsAt = product.sale?.showCountdown ? product.sale.endsAt : null;
  const canBuy = Boolean(variant?.available);
  const status = (): { text: string; tone: string } => {
    if (!variant) return { text: copy.unavailable, tone: 'text-muted-foreground' };
    if (!variant.available) return { text: copy.soldOut, tone: 'text-destructive' };
    if (variant.lowStock) return { text: copy.lowStock, tone: 'text-warning' };
    return { text: copy.inStock, tone: 'text-success' };
  };
  const state = status();

  const idleLabel = canBuy ? copy.addToCart : copy.soldOut;
  const addButton = (className?: string): ReactNode => (
    <Button type="button" size="lg" className={className} disabled={!canBuy || adding} onClick={() => void add()}>
      {adding ? <Spinner data-icon="inline-start" /> : null}
      {adding ? copy.adding : idleLabel}
    </Button>
  );

  const buyNowButton = (className?: string): ReactNode =>
    STOREFRONT_FEATURES.checkout && canBuy ? (
      <Button type="button" size="lg" variant="secondary" className={className} disabled={adding} onClick={buyNow}>
        {t.checkout.buyNow}
      </Button>
    ) : null;

  // grid-cols-1 (minmax(0, 1fr)) lets the column shrink with narrow cards instead of growing to its content.
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-12">
      <ProductGallery media={product.media} title={product.title} focusId={variant?.imageId ?? null} />
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          {product.brand ? <p className="text-sm font-medium text-muted-foreground">{product.brand}</p> : null}
          <h1 className="type-h1 text-balance" lang={product.contentLocale} dir={contentDir}>{product.title}</h1>
          {product.contentLocale === locale ? null : <p className="text-xs text-muted-foreground">{copy.fallbackNotice}</p>}
          <p className="flex flex-wrap items-baseline gap-3 tabular-nums">
            <span className={cn('font-heading text-3xl font-semibold', discount === null ? 'text-foreground' : 'text-deal')}>{price === null ? '—' : formatPrice(locale, price)}</span>
            {compareAt !== null && discount !== null ? <s className="text-muted-foreground">{formatPrice(locale, compareAt)}</s> : null}
            {discount !== null ? <Badge className="rounded-sm bg-deal text-white">{fill(copy.discount, { percent: formatNumber(locale, discount) })}</Badge> : null}
          </p>
          {endsAt ? <Countdown endsAt={endsAt} locale={locale} copy={t.shop} className="self-start rounded-md bg-deal/10 px-2.5 py-1 text-sm font-semibold text-deal" /> : null}
          {product.shortDescription ? <p className="text-muted-foreground text-pretty" lang={product.contentLocale} dir={contentDir}>{product.shortDescription}</p> : null}
        </div>

        {product.options.map((option, index) => (
          <fieldset key={option.name} className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{fill(copy.choose, { option: option.name })}</legend>
            <div className="flex flex-wrap gap-2">
              {option.values.map((value) => {
                const valueStatus = valueState(product, selection, index, value.id);
                const selected = selection[index] === value.id;
                return value.swatchHex ? (
                  <button
                    key={value.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={value.label}
                    title={value.label}
                    disabled={valueStatus === 'missing'}
                    onClick={() => select(index, value.id)}
                    className={cn(
                      'size-9 rounded-full outline outline-2 outline-offset-2 transition-[outline-color] disabled:cursor-not-allowed disabled:opacity-30',
                      selected ? 'outline-primary' : 'outline-transparent hover:outline-border',
                      valueStatus === 'soldOut' ? 'opacity-50' : '',
                    )}
                    style={{ backgroundColor: value.swatchHex }}
                  />
                ) : (
                  <Button
                    key={value.id}
                    type="button"
                    variant={selected ? 'default' : 'outline'}
                    aria-pressed={selected}
                    disabled={valueStatus === 'missing'}
                    className={cn(valueStatus === 'soldOut' ? 'line-through decoration-1 opacity-60' : '')}
                    onClick={() => select(index, value.id)}
                  >
                    {value.label}
                  </Button>
                );
              })}
            </div>
          </fieldset>
        ))}

        <div className="flex flex-col gap-1 text-sm">
          <span className={cn('font-medium', state.tone)}>{state.text}</span>
          {variant ? <span className="text-muted-foreground">{copy.sku}: <span dir="ltr">{variant.sku}</span></span> : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-lg border" role="group" aria-label={copy.quantity}>
            <Button type="button" variant="ghost" size="icon" aria-label={copy.decrease} disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}>
              <MinusIcon />
            </Button>
            <output className="w-10 text-center tabular-nums" aria-live="polite">{formatNumber(locale, quantity)}</output>
            <Button type="button" variant="ghost" size="icon" aria-label={copy.increase} disabled={quantity >= MAX_CART_LINE_QUANTITY} onClick={() => setQuantity(quantity + 1)}>
              <PlusIcon />
            </Button>
          </div>
          {addButton('flex-1')}
        </div>
        {buyNowButton('w-full')}
      </div>

      {/* On phones the purchase stays at hand while reading the page. */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t bg-background/95 p-3 backdrop-blur md:hidden">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm" lang={product.contentLocale} dir={contentDir}>{product.title}</span>
          <span className="font-semibold tabular-nums">{price === null ? '—' : formatPrice(locale, price)}</span>
        </span>
        {buyNowButton()}
        {addButton()}
      </div>
    </div>
  );
};
