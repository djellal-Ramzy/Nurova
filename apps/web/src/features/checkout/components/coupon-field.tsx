'use client';

import type { CheckoutCoupon } from '@nuvora/contracts';
import { normalizeCouponCode } from '@nuvora/validation';
import { TicketPercentIcon, XIcon } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { couponMessage } from '../model';

type CouponFieldProps = {
  /** The code sent with the quote, or "" for none. */
  applied: string;
  /** What the last quote said about it; null until a quote with this code arrives. */
  result: CheckoutCoupon | null;
  onApply: (code: string) => void;
  onRemove: () => void;
};

const TONE_CLASS = { success: 'text-success', info: 'text-muted-foreground', error: 'text-destructive' } as const;

/**
 * "Have a discount code?", folded until asked for. The code is checked by the
 * server quote; the answer (applied, better offer, unknown…) shows under it.
 * It sits inside the order form, so Enter applies the code instead of placing the order.
 */
export const CouponField = ({ applied, result, onApply, onRemove }: CouponFieldProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.checkout.coupon;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');

  const apply = (): void => {
    const code = normalizeCouponCode(draft);
    if (code) onApply(code);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    apply();
  };

  if (applied) {
    const message = result && result.code === applied ? couponMessage(t.checkout, locale, result) : null;
    return (
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-2 text-sm">
          <TicketPercentIcon aria-hidden className="size-4 text-muted-foreground" />
          <span dir="ltr" className="font-mono font-medium">
            {applied}
          </span>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={fill(copy.removeLabel, { code: applied })} onClick={onRemove}>
            <XIcon />
          </Button>
        </span>
        <p role="status" className={cn('text-xs', message ? TONE_CLASS[message.tone] : 'text-muted-foreground')}>
          {message ? message.text : copy.pending}
        </p>
      </div>
    );
  }

  if (!open) {
    return (
      <Button type="button" variant="link" className="h-auto self-start p-0 text-sm" onClick={() => setOpen(true)}>
        {copy.toggle}
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="checkout-coupon" className="text-sm font-medium">
        {copy.label}
      </label>
      <span className="flex gap-2">
        <Input id="checkout-coupon" dir="ltr" autoCapitalize="characters" autoComplete="off" spellCheck={false} className="font-mono uppercase" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} />
        <Button type="button" variant="secondary" onClick={apply} disabled={draft.trim() === ''}>
          {copy.apply}
        </Button>
      </span>
    </div>
  );
};
