import type { PublicImage } from '@nuvora/contracts';
import Image from 'next/image';
import type { ReactNode } from 'react';
import { HeroParallax } from '@/components/motion/reveal';
import { CloudImage } from '@/features/shop/components/cloud-image';
import heroArt from '../assets/hero.webp';

/**
 * The hero's 3D artwork. Below `md` it sits under the copy as its own band;
 * from `md` up it fills the whole hero behind the copy, with a gradient that
 * keeps the text side readable. In RTL the picture is mirrored so the
 * products always face the copy from the far side. A picture set in the
 * content admin replaces the built-in art; it is never mirrored, since it may
 * hold text or a logo.
 */
export const HomeHeroArt = ({ image }: { image?: PublicImage | null }): ReactNode => (
  <div aria-hidden className="pointer-events-none relative -mt-6 h-64 sm:h-80 md:absolute md:inset-0 md:mt-0 md:h-auto">
    <HeroParallax className="absolute inset-0 overflow-hidden">
      {image ? (
        <CloudImage src={image.url} alt="" fill preload sizes="100vw" className="object-cover object-center md:object-right rtl:md:object-left" />
      ) : (
        <Image
          src={heroArt}
          alt=""
          fill
          preload
          placeholder="blur"
          sizes="100vw"
          className="object-cover object-[82%_50%] md:object-right rtl:-scale-x-100"
        />
      )}
    </HeroParallax>
    {/* Text-side scrim: only needed where the copy sits on top of the picture. */}
    <div className="absolute inset-0 hidden bg-linear-to-r from-hero-ink from-30% via-hero-ink/70 via-50% to-transparent to-75% md:block rtl:bg-linear-to-l" />
    {/* Blend the picture's top and bottom edges into the band. */}
    <div className="absolute inset-x-0 top-0 h-16 bg-linear-to-b from-hero-ink to-transparent md:hidden" />
    <div className="absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-hero-ink-deep/80 to-transparent" />
  </div>
);
