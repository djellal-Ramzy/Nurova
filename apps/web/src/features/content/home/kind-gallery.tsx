'use client';

import { SECTION_KINDS, SINGLETON_KINDS, type SectionKind } from '@nuvora/validation';
import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';

/** How many placeholder blocks each sketch draws. */
const SKETCH = { tiles: 3, chips: 5, cards: 4 } as const;
/** Keys for n placeholder blocks. */
const slots = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

/* Schematic previews: grey blocks that sketch each kind's layout, never real content. */

const Bar = ({ className }: { className?: string }): ReactNode => <span className={cn('block h-1.5 rounded-full bg-muted-foreground/30', className)} />;
const Tile = ({ className }: { className?: string }): ReactNode => <span className={cn('block rounded-sm bg-muted-foreground/15', className)} />;

const SCHEMATICS: Readonly<Record<SectionKind, () => ReactNode>> = {
  hero: () => (
    <span className="flex h-full flex-col justify-center gap-1.5 rounded-sm bg-hero-ink p-3">
      <Bar className="w-3/4 bg-white/60" />
      <Bar className="w-1/2 bg-white/35" />
      <span className="mt-1 flex gap-1">
        <span className="h-2.5 w-8 rounded-full bg-action" />
        <span className="h-2.5 w-8 rounded-full ring-1 ring-white/40" />
      </span>
    </span>
  ),
  collections: () => (
    <span className="grid h-full grid-cols-4 gap-1">
      {slots(SKETCH.tiles).map((tile) => (
        <Tile key={tile} />
      ))}
      <Tile className="bg-dawn/60" />
    </span>
  ),
  categories: () => (
    <span className="flex h-full flex-col justify-center gap-2">
      <Bar className="w-1/3" />
      <span className="flex flex-wrap gap-1">
        {slots(SKETCH.chips).map((chip) => (
          <span key={chip} className="h-3 w-7 rounded-full bg-muted-foreground/15" />
        ))}
      </span>
    </span>
  ),
  new_arrivals: () => (
    <span className="flex h-full flex-col gap-1.5">
      <Bar className="w-1/3" />
      <span className="grid flex-1 grid-cols-4 gap-1">
        {slots(SKETCH.cards).map((card) => (
          <Tile key={card} />
        ))}
      </span>
    </span>
  ),
  steps: () => (
    <span className="flex h-full items-center justify-between gap-1 px-1">
      {slots(SKETCH.cards).map((step) => (
        <span key={step} className="flex flex-1 flex-col items-center gap-1">
          <span className="size-3.5 rounded-full bg-action" />
          <Bar className="w-3/4" />
        </span>
      ))}
    </span>
  ),
  promises: () => (
    <span className="grid h-full grid-cols-2 gap-1">
      {slots(SKETCH.cards).map((promise) => (
        <span key={promise} className="flex items-center gap-1 rounded-sm bg-muted-foreground/10 px-1.5">
          <span className="size-2.5 shrink-0 rounded-full bg-dawn/70" />
          <Bar className="w-full" />
        </span>
      ))}
    </span>
  ),
  help_cta: () => (
    <span className="flex h-full items-center justify-between gap-2 rounded-sm bg-nav-deep px-3">
      <span className="flex flex-1 flex-col gap-1">
        <Bar className="w-3/4 bg-white/60" />
        <Bar className="w-1/2 bg-white/35" />
      </span>
      <span className="h-3 w-8 rounded-full bg-action" />
    </span>
  ),
  banner: () => (
    <span className="grid h-full grid-cols-2 overflow-hidden rounded-sm">
      <span className="flex flex-col justify-center gap-1.5 bg-dawn/25 p-2">
        <Bar className="w-3/4" />
        <span className="h-2.5 w-8 rounded-full bg-action" />
      </span>
      <span className="bg-linear-to-br from-primary/40 to-dawn/50" />
    </span>
  ),
};

type KindGalleryProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Kinds already on the homepage; hero and steps can only appear once. */
  presentKinds: readonly SectionKind[];
  /** Kinds that can be added right now; the others are shown but disabled. */
  availableKinds: readonly SectionKind[];
  onPick: (kind: SectionKind) => void;
};

/** Every section kind as a card with a sketch of its layout. */
export const KindGallery = ({ open, onOpenChange, presentKinds, availableKinds, onPick }: KindGalleryProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{copy.home.galleryTitle}</DialogTitle>
          <DialogDescription>{copy.home.galleryLead}</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SECTION_KINDS.map((kind) => {
            const taken = SINGLETON_KINDS.includes(kind) && presentKinds.includes(kind);
            const disabled = taken || !availableKinds.includes(kind);
            const Schematic = SCHEMATICS[kind];
            return (
              <li key={kind}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(kind)}
                  className="group flex h-full w-full flex-col gap-3 rounded-lg border bg-card p-3 text-start transition-[border-color,box-shadow] outline-none hover:border-primary/50 hover:shadow-sm focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-border disabled:hover:shadow-none"
                >
                  <span aria-hidden className="block h-20 rounded-md bg-surface-sunken p-2">
                    <Schematic />
                  </span>
                  <span className="flex flex-col gap-1">
                    <span className="font-semibold">{copy.kinds[kind].name}</span>
                    <span className="text-sm text-muted-foreground">{taken ? copy.home.singletonTaken : copy.kinds[kind].description}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
};
