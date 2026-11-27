'use client';

import type { PublicMedia } from '@nuvora/contracts';
import { ChevronLeftIcon, ChevronRightIcon, ImageIcon, MaximizeIcon, PlayIcon } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';

/** A horizontal drag longer than this changes the image. */
const SWIPE_PX = 40;
const MAIN_SIZES = '(min-width: 1024px) 50vw, 100vw';
const THUMB_SIZE = 72;

type ProductGalleryProps = {
  media: readonly PublicMedia[];
  title: string;
  /** The media to show (the selected variant's image); follows it when it changes. */
  focusId: string | null;
};

/** Main image with thumbnails, swipe and arrow keys, a fullscreen zoom, and videos. */
export const ProductGallery = ({ media, title, focusId }: ProductGalleryProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.product;
  const rtl = locale === 'ar';
  const [index, setIndex] = useState(() => Math.max(0, media.findIndex((item) => item.id === focusId)));
  const [followed, setFollowed] = useState(focusId);
  const [zoomed, setZoomed] = useState(false);
  const start = useRef<number | null>(null);

  // A new variant image takes over, without fighting the shopper's own browsing otherwise.
  if (focusId !== followed) {
    setFollowed(focusId);
    const target = media.findIndex((item) => item.id === focusId);
    if (target >= 0) setIndex(target);
  }

  if (media.length === 0) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-2xl bg-muted">
        <ImageIcon aria-hidden className="size-10 text-muted-foreground" />
      </div>
    );
  }

  const count = media.length;
  const go = (step: number): void => setIndex((current) => (current + step + count) % count);
  // In a right-to-left page the "next" image sits to the left.
  const forward = rtl ? -1 : 1;

  const onPointerDown = (event: PointerEvent): void => {
    start.current = event.clientX;
  };
  const onPointerUp = (event: PointerEvent): void => {
    if (start.current === null) return;
    const moved = event.clientX - start.current;
    start.current = null;
    if (Math.abs(moved) < SWIPE_PX) return;
    go(moved < 0 ? forward : -forward);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowRight') go(forward);
    if (event.key === 'ArrowLeft') go(-forward);
  };

  const current = media[index] ?? media[0];
  const label = fill(copy.image, { index: formatNumber(locale, index + 1), count: formatNumber(locale, count) });

  return (
    <section aria-label={copy.gallery} aria-roledescription="carousel" className="flex flex-col gap-3">
      <div
        className="relative aspect-square touch-pan-y overflow-hidden rounded-2xl bg-muted outline outline-1 -outline-offset-1 outline-black/5 select-none"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onKeyDown={onKeyDown}
        tabIndex={0}
        aria-label={label}
      >
        <Slide media={current} title={title} priority />
        {current.kind === 'image' ? (
          <Button type="button" size="icon-sm" variant="secondary" className="absolute end-3 top-3" aria-label={copy.enlarge} onClick={() => setZoomed(true)}>
            <MaximizeIcon />
          </Button>
        ) : null}
        {count > 1 ? (
          <>
            <Button type="button" size="icon-sm" variant="secondary" className="absolute start-3 top-1/2 -translate-y-1/2" aria-label={copy.previousImage} onClick={() => go(-1)}>
              <ChevronLeftIcon className="rtl:rotate-180" />
            </Button>
            <Button type="button" size="icon-sm" variant="secondary" className="absolute end-3 top-1/2 -translate-y-1/2" aria-label={copy.nextImage} onClick={() => go(1)}>
              <ChevronRightIcon className="rtl:rotate-180" />
            </Button>
          </>
        ) : null}
      </div>
      {count > 1 ? (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {media.map((item, position) => (
            <li key={item.id} className="shrink-0">
              <button
                type="button"
                aria-label={fill(copy.image, { index: formatNumber(locale, position + 1), count: formatNumber(locale, count) })}
                aria-current={position === index}
                onClick={() => setIndex(position)}
                className={cn('relative block size-[72px] overflow-hidden rounded-lg outline outline-2 -outline-offset-2', position === index ? 'outline-primary' : 'outline-transparent')}
              >
                <CloudImage src={item.urls.poster ?? item.urls.original} alt="" width={THUMB_SIZE} height={THUMB_SIZE} className="size-full object-cover" />
                {item.kind === 'video' ? <PlayIcon aria-hidden className="absolute inset-0 m-auto size-5 text-white drop-shadow" /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Dialog open={zoomed} onOpenChange={setZoomed}>
        <DialogContent className="h-[90vh] max-w-[95vw] p-2 sm:max-w-[95vw]">
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <div className="relative size-full">
            <CloudImage src={current.urls.original} alt={current.alt ?? title} fill sizes="95vw" className="object-contain" />
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
};

const Slide = ({ media, title, priority }: { media: PublicMedia; title: string; priority: boolean }): ReactNode =>
  media.kind === 'video' ? (
    <video key={media.id} src={media.urls.original} poster={media.urls.poster ?? undefined} controls playsInline preload="metadata" className="size-full object-contain">
      <track kind="captions" />
    </video>
  ) : (
    <CloudImage key={media.id} src={media.urls.original} alt={media.alt ?? title} fill sizes={MAIN_SIZES} priority={priority} className="object-cover" />
  );
