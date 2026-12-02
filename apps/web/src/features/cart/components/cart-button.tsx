'use client';

import { ShoppingBagIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { localizePath } from '@/i18n/config';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { useCart } from '../cart-store';

/** The header cart: a link to the cart page with the number of items to buy. */
export const CartButton = (): ReactNode => {
  const { locale, t } = useI18n();
  const count = useCart()?.itemCount ?? 0;
  const label = count > 0 ? fill(t.cart.open, { count: formatNumber(locale, count) }) : t.cart.openEmpty;
  return (
    <Link href={localizePath(locale, '/cart')} aria-label={label} title={label} className={`${buttonVariants({ variant: 'ghost', size: 'icon' })} relative`}>
      <ShoppingBagIcon />
      {count > 0 ? (
        <span aria-hidden className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
          {formatNumber(locale, count)}
        </span>
      ) : null}
    </Link>
  );
};
