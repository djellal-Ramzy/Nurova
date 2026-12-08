import type { PublicProductCard } from '@nuvora/contracts';
import { LOCALE_DEFINITIONS, type Locale } from '@/i18n/config';
import type { ShopCopy } from '@/i18n/dictionaries/storefront/en';
import { fill, formatNumber } from '@/i18n/format';

const PERCENT = 100;
const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const MINUTES_PER_DAY = MINUTES_PER_HOUR * HOURS_PER_DAY;

/** Whole-percent saving of the lowest price against the compare-at price, or null when there is none. */
export const discountPercent = (price: number, compareAt: number | null): number | null => {
  if (compareAt === null || !(compareAt > price) || !(price > 0)) return null;
  const percent = Math.round(((compareAt - price) / compareAt) * PERCENT);
  return percent > 0 ? percent : null;
};

export type CardSale = { price: string; listPrice: string; badge: string };

/**
 * What a card shows as a saving: a live campaign first, else the product's
 * own compare-at price. Null when there is nothing to strike through.
 */
export const saleOfCard = (
  card: Pick<PublicProductCard, 'priceMin' | 'compareAtPrice' | 'sale'>,
  locale: Locale,
  badgeCopy: string,
): CardSale | null => {
  const badge = (percent: number): string => fill(badgeCopy, { percent: formatNumber(locale, percent) });
  if (card.sale) return { price: card.sale.price, listPrice: card.sale.listPrice, badge: badge(card.sale.percent) };
  const compareAt = card.compareAtPrice === null ? null : Number(card.compareAtPrice);
  const percent = discountPercent(Number(card.priceMin), compareAt);
  return percent === null || card.compareAtPrice === null ? null : { price: card.priceMin, listPrice: card.compareAtPrice, badge: badge(percent) };
};

type CountdownCopy = Pick<ShopCopy, 'endsIn' | 'offerEnded' | 'days' | 'hours' | 'minutes'>;

/** "Ends in 2 d 14 h", "Ends in 5 h 10 min", "Ends in 1 min"; the ended text once the time is up. */
export const countdownText = (copy: CountdownCopy, locale: Locale, endsAt: string, now: Date): string => {
  const left = Math.ceil((new Date(endsAt).getTime() - now.getTime()) / MINUTE_MS);
  if (!(left > 0)) return copy.offerEnded;
  const days = Math.floor(left / MINUTES_PER_DAY);
  const hours = Math.floor((left % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  const minutes = left % MINUTES_PER_HOUR;
  const unit = (template: string, count: number): string => fill(template, { count: formatNumber(locale, count) });
  const parts =
    days > 0
      ? [unit(copy.days[new Intl.PluralRules(LOCALE_DEFINITIONS[locale].intl).select(days)], days), hours > 0 ? unit(copy.hours, hours) : null]
      : [hours > 0 ? unit(copy.hours, hours) : null, minutes > 0 ? unit(copy.minutes, minutes) : null];
  return fill(copy.endsIn, { time: parts.filter((part) => part !== null).join(' ') });
};
