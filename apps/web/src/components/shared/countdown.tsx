'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { countdownText } from '@/features/shop/sale';
import type { Locale } from '@/i18n/config';
import type { ShopCopy } from '@/i18n/dictionaries/storefront/en';
import { cn } from '@/lib/utils';

const TICK_MS = 60_000;

type CountdownProps = { endsAt: string; locale: Locale; copy: ShopCopy; className?: string };

/**
 * "Ends in 2 d 14 h", refreshed each minute; the ended text once time is up.
 * Read on the device only (the server's clock would not match), and never
 * announced: a ticking live region would talk over the page.
 */
export const Countdown = ({ endsAt, locale, copy, className }: CountdownProps): ReactNode => {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = (): void => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span aria-live="off" className={cn('tabular-nums', className)}>
      {now === null ? ' ' : countdownText(copy, locale, endsAt, now)}
    </span>
  );
};
