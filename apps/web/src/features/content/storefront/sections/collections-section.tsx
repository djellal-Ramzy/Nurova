import { ArrowRightIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { RevealGroup, RevealItem } from '@/components/motion/reveal';
import { PhotoTileArt, SparkTileArt, tileClass } from '@/features/storefront/components/home-catalog';
import { cn } from '@/lib/utils';
import { hrefFor } from '../home-layout';
import type { SectionProps } from './section-types';

/** Over the hero the tiles start once the hero copy is under way. */
const OVER_HERO_DELAY = 0.35;

type CollectionTile = SectionProps<'collections'>['section']['items'][number];

/**
 * A tile's picture: its own upload or its category's; without one, a link tile
 * shows the nova spark of the "whole shop" tile and a category tile a placeholder.
 */
const TileArt = ({ tile }: { tile: CollectionTile }): ReactNode =>
  tile.image || tile.source === 'category' ? <PhotoTileArt src={tile.image?.url ?? null} /> : <SparkTileArt />;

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
            <TileArt tile={item} />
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
