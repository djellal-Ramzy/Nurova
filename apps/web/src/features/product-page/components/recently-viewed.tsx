'use client';

import type { PublicProductCard } from '@nuvora/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { ProductCard } from '@/features/shop/components/product-card';
import { useI18n } from '@/i18n/i18n-provider';

const MAX_REMEMBERED = 12;
const MAX_SHOWN = 4;
const keyOf = (locale: string): string => `nuvora:recently-viewed:${locale}`;

const isCard = (value: unknown): value is PublicProductCard =>
  typeof value === 'object' && value !== null && 'slug' in value && typeof value.slug === 'string' && 'title' in value && 'priceMin' in value;

/** Stored in this browser only; unreadable or blocked storage just means an empty list. */
const read = (locale: string): PublicProductCard[] => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(keyOf(locale)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isCard) : [];
  } catch {
    return [];
  }
};

const write = (locale: string, cards: readonly PublicProductCard[]): void => {
  try {
    window.localStorage.setItem(keyOf(locale), JSON.stringify(cards));
  } catch {
    // Private browsing or full storage: the list is a convenience, not a requirement.
  }
};

/** Remembers this product and shows the others viewed before it, in this language. */
export const RecentlyViewed = ({ current }: { current: PublicProductCard }): ReactNode => {
  const { locale, t } = useI18n();
  const [others, setOthers] = useState<PublicProductCard[]>([]);

  useEffect(() => {
    const previous = read(locale).filter((card) => card.slug !== current.slug);
    write(locale, [current, ...previous].slice(0, MAX_REMEMBERED));
    // Reading storage can only happen after hydration; this is the external store the effect syncs from.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOthers(previous.slice(0, MAX_SHOWN));
  }, [current, locale]);

  if (others.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="type-h3">{t.product.recentlyViewed}</h2>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-4">
        {others.map((card) => (
          <li key={card.slug}>
            <ProductCard card={card} locale={locale} t={t} />
          </li>
        ))}
      </ul>
    </section>
  );
};
