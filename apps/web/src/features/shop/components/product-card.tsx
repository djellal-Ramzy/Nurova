import type { PublicProductCard } from '@nuvora/contracts';
import { ImageIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatPrice } from '@/i18n/format';
import { CloudImage } from './cloud-image';

/** Grid columns, so the browser downloads images no wider than a card. */
const CARD_SIZES = '(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw';
const RATIO_WIDTH = 4;
const RATIO_HEIGHT = 5;

export const productPath = (locale: Locale, slug: string): string => localizePath(locale, `/p/${encodeURIComponent(slug)}`);

type ProductCardProps = { card: PublicProductCard; locale: Locale; t: Dictionary; priority?: boolean };

export const ProductCard = ({ card, locale, t, priority = false }: ProductCardProps): ReactNode => {
  const price = (value: string): string => formatPrice(locale, Number(value));
  const ranged = card.priceMin !== card.priceMax;
  const contentDir = card.contentLocale === 'ar' ? 'rtl' : 'ltr';
  return (
    <Link href={productPath(locale, card.slug)} className="group flex flex-col gap-3 rounded-xl outline-offset-4">
      <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-muted outline outline-1 -outline-offset-1 outline-black/5">
        {card.image ? (
          <CloudImage
            src={card.image.urls.original}
            alt={card.image.alt ?? card.title}
            fill
            sizes={CARD_SIZES}
            priority={priority}
            className="object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
          />
        ) : (
          <span className="flex size-full items-center justify-center" style={{ aspectRatio: `${RATIO_WIDTH} / ${RATIO_HEIGHT}` }}>
            <ImageIcon aria-hidden className="size-8 text-muted-foreground" />
          </span>
        )}
        {card.available ? null : (
          <Badge variant="secondary" className="absolute start-2 top-2">
            {t.shop.soldOut}
          </Badge>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="line-clamp-2 text-sm font-medium text-pretty" lang={card.contentLocale} dir={contentDir}>
          {card.title}
        </h3>
        <p className="flex flex-wrap items-baseline gap-2 text-sm tabular-nums">
          <span className="font-semibold">{ranged ? fill(t.shop.from, { price: price(card.priceMin) }) : price(card.priceMin)}</span>
          {card.compareAtPrice ? <s className="text-muted-foreground">{price(card.compareAtPrice)}</s> : null}
        </p>
      </div>
    </Link>
  );
};
