import { CheckIcon, CircleAlertIcon, MinusIcon, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type StatusTone = 'success' | 'danger' | 'neutral' | 'primary';

/**
 * Design system badges: success and danger are coloured text on a raised
 * surface with a hairline, always with a glyph so meaning never rests on colour;
 * primary is the soft selection wash; neutral the sunken surface.
 */
const TONES: Readonly<Record<StatusTone, { className: string; icon: LucideIcon | null }>> = {
  success: { className: 'bg-surface-raised text-success ring-1 ring-inset ring-border', icon: CheckIcon },
  danger: { className: 'bg-surface-raised text-destructive ring-1 ring-inset ring-border', icon: CircleAlertIcon },
  neutral: { className: 'bg-surface-sunken text-foreground', icon: MinusIcon },
  primary: { className: 'bg-primary-soft text-primary-ink', icon: null },
};

export const StatusBadge = ({ tone, children, className }: { tone: StatusTone; children: ReactNode; className?: string }): ReactNode => {
  const { className: toneClass, icon: Icon } = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex h-[22px] w-fit shrink-0 items-center gap-1 rounded-sm px-2 text-xs leading-4 font-semibold tracking-[0.01em] whitespace-nowrap',
        toneClass,
        className,
      )}
    >
      {Icon ? <Icon aria-hidden className="size-3" strokeWidth={2.5} /> : null}
      {children}
    </span>
  );
};
