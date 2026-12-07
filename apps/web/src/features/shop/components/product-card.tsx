import type { PublicProductCard } from '@nuvora/contracts';
import { ImageIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatNumber, formatPrice } from '@/i18n/format';
import { cn } from '@/lib/utils';
import { CloudImage } from './cloud-image';

/** Grid columns, so the browser downloads images no wider than a card. */
const DEFAULT_SIZES = '(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw';
const PERCENT = 100;

export const productPath = (locale: Locale, slug: string): string => localizePath(locale, `/p/${encodeURIComponent(slug)}`);

/** Whole-percent saving of the lowest price against the compare-at price, or null when there is none. */
export const discountPercent = (price: number, compareAt: number | null): number | null => {
  if (compareAt === null || !(compareAt > price) || !(price > 0)) return null;
  const percent = Math.round(((compareAt - price) / compareAt) * PERCENT);
  return percent > 0 ? percent : null;
};

type ProductCardProps = {
  card: PublicProductCard;
  locale: Locale;
  t: Dictionary;
  priority?: boolean;
  /** `sizes` for the image when the card sits in a layout other than the shop grid. */
  sizes?: string;
  className?: string;
};

/**
 * Listing tile (design system ProductCard): white tile, square photo on white,
 * title, price with compare-at and saving, stock state in words.
 */
export const ProductCard = ({ card, locale, t, priority = false, sizes = DEFAULT_SIZES, className }: ProductCardProps): ReactNode => {
  const price = (value: string): string => formatPrice(locale, Number(value));
  const ranged = card.priceMin !== card.priceMax;
  const contentDir = card.contentLocale === 'ar' ? 'rtl' : 'ltr';
  const saving = discountPercent(Number(card.priceMin), card.compareAtPrice === null ? null : Number(card.compareAtPrice));

  return (
    <Link
      href={productPath(locale, card.slug)}
      className={cn(
        // The homepage tile gesture: a short lift and a deeper shadow; still under reduced motion.
        'group flex flex-col gap-3 rounded-xl bg-card p-3 shadow-sm ring-1 ring-black/5 outline-offset-4 transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-4 dark:ring-white/10',
        className,
      )}
    >
      <div className="relative aspect-square overflow-hidden rounded-lg bg-white">
        {card.image ? (
          <CloudImage
            src={card.image.urls.original}
            alt={card.image.alt ?? card.title}
            fill
            sizes={sizes}
            priority={priority}
            className="object-contain transition-transform duration-300 group-hover:scale-[1.04] motion-reduce:transition-none"
          />
        ) : (
          <span className="flex size-full items-center justify-center bg-muted">
            <ImageIcon aria-hidden className="size-8 text-muted-foreground" />
          </span>
        )}
        {saving === null ? null : (
          <span className="absolute start-2 top-2 rounded-sm bg-deal px-2 py-0.5 text-xs font-bold text-white tabular-nums">
            {fill(t.shop.discount, { percent: formatNumber(locale, saving) })}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5">
        <h3 className="line-clamp-2 text-sm leading-5 font-semibold text-pretty group-hover:text-link-hover" lang={card.contentLocale} dir={contentDir}>
          {card.title}
        </h3>
        <p className="mt-auto flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
          <span className={cn('font-heading text-lg font-semibold', saving === null ? 'text-foreground' : 'text-deal')}>
            {ranged ? fill(t.shop.from, { price: price(card.priceMin) }) : price(card.priceMin)}
          </span>
          {card.compareAtPrice ? <s className="text-xs text-muted-foreground">{price(card.compareAtPrice)}</s> : null}
        </p>
        <p className={cn('text-xs font-semibold', card.available ? 'text-success' : 'text-muted-foreground')}>
          {card.available ? t.product.inStock : t.shop.soldOut}
        </p>
      </div>
    </Link>
  );
};
