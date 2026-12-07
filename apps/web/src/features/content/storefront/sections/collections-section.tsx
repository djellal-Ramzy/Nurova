import type { PublicImage } from '@nuvora/contracts';
import { ArrowRightIcon } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { RevealGroup, RevealItem } from '@/components/motion/reveal';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { COLLECTION_ART, SparkTileArt, tileClass } from '@/features/storefront/components/home-catalog';
import { cn } from '@/lib/utils';
import { hrefFor } from '../home-layout';
import type { SectionProps } from './section-types';

/** Over the hero the tiles start once the hero copy is under way. */
const OVER_HERO_DELAY = 0.35;
const TILE_SIZES = '(min-width: 1024px) 25vw, 50vw';
const ZOOM_ON_HOVER = 'object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none';

/**
 * A tile's picture: its own upload, else the built-in collection art for its
 * position, else the nova spark that the built-in "whole shop" tile uses.
 */
const TileArt = ({ image, index }: { image: PublicImage | null; index: number }): ReactNode => {
  const art = COLLECTION_ART[index];
  if (!image && !art) return <SparkTileArt />;
  return (
    <span className="relative block aspect-[4/3] overflow-hidden bg-[#e4e7eb]">
      {image ? (
        <CloudImage src={image.url} alt="" fill sizes={TILE_SIZES} className={ZOOM_ON_HOVER} />
      ) : (
        <Image src={art} alt="" fill placeholder="blur" sizes={TILE_SIZES} className={ZOOM_ON_HOVER} />
      )}
    </span>
  );
};

type CollectionsSectionProps = SectionProps<'collections'> & {
  /** Riding over the hero, the tiles speak for themselves and the heading is for screen readers only. */
  overHero: boolean;
};

export const CollectionsSection = ({ section, locale, headingId, overHero }: CollectionsSectionProps): ReactNode => (
  <section aria-labelledby={headingId} className="flex flex-col gap-5">
    <h2 id={headingId} className={overHero ? 'sr-only' : 'type-h2'}>
      {section.title}
    </h2>
    <RevealGroup as="ul" immediate={overHero} delay={overHero ? OVER_HERO_DELAY : 0} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {section.items.map((item, index) => (
        <RevealItem as="li" key={`${item.label}-${index}`}>
          <Link href={hrefFor(locale, item.href)} className={tileClass}>
            <TileArt image={item.image} index={index} />
            <span className={cn('flex gap-2 px-4 py-3.5', item.note ? 'flex-col gap-0.5' : 'items-center justify-between')}>
              <span className="font-semibold">{item.label}</span>
              {item.note ? (
                <span className="text-xs font-medium text-dawn-ink">{item.note}</span>
              ) : (
                <ArrowRightIcon
                  aria-hidden
                  className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              )}
            </span>
          </Link>
        </RevealItem>
      ))}
    </RevealGroup>
  </section>
);
