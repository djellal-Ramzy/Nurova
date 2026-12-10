import type { PublicImage } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { MaskReveal } from '@/components/motion/mask-reveal';
import { Parallax } from '@/components/motion/parallax';
import { Reveal } from '@/components/motion/reveal';
import { buttonVariants } from '@/components/ui/button';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { cn } from '@/lib/utils';
import { CtaLink } from './cta-link';
import type { SectionOf, SectionProps } from './section-types';

type BannerTone = SectionOf<'banner'>['tone'];

type ToneStyle = {
  surface: string;
  title: string;
  body: string;
  eyebrow: string;
  button: string;
  /** Overlay scrim: the tone fading out over the picture, toward the far side. */
  scrim: string;
};

/**
 * Each tone keeps its own fixed text colours whatever the page theme, so the
 * pairs stay above 4.5:1. On dawn the yellow action button would melt into
 * the orange, so it turns spruce there.
 */
const TONES: Readonly<Record<BannerTone, ToneStyle>> = {
  spruce: {
    surface: 'bg-brand-spruce',
    title: 'text-white',
    body: 'text-white/75',
    eyebrow: 'text-brand-dawn',
    button: buttonVariants({ size: 'lg' }),
    scrim: 'from-brand-spruce via-brand-spruce/75',
  },
  aurora: {
    surface: 'bg-brand-aurora',
    title: 'text-white',
    body: 'text-white/75',
    eyebrow: 'text-brand-dawn',
    button: buttonVariants({ size: 'lg' }),
    scrim: 'from-brand-aurora via-brand-aurora/75',
  },
  dawn: {
    surface: 'bg-brand-dawn',
    title: 'text-on-dawn',
    body: 'text-on-dawn/80',
    eyebrow: 'text-on-dawn/75',
    button: cn(buttonVariants({ size: 'lg' }), 'bg-brand-spruce text-white hover:bg-brand-aurora'),
    scrim: 'from-brand-dawn via-brand-dawn/80',
  },
  bone: {
    surface: 'bg-brand-bone ring-1 ring-black/5',
    title: 'text-brand-spruce',
    body: 'text-brand-spruce/75',
    eyebrow: 'text-brand-spruce/70',
    button: buttonVariants({ size: 'lg' }),
    scrim: 'from-brand-bone via-brand-bone/85',
  },
};

/** Desktop picture beside the copy is about half the column; overlays span it. */
const SPLIT_SIZES = '(min-width: 768px) 40vw, 100vw';
const OVERLAY_SIZES = '(min-width: 1280px) 1280px, 100vw';
/** Gentler drift than the hero: the banner sits mid-page. */
const BANNER_SHIFT = 5;

/**
 * The banner picture, with its own mobile crop when one was uploaded. It
 * bleeds past its frame top and bottom so the parallax drift never shows an edge.
 */
const BannerPicture = ({ image, sizes }: { image: PublicImage; sizes: string }): ReactNode => (
  <Parallax shift={BANNER_SHIFT} className="absolute inset-0 overflow-hidden">
    <div className="absolute inset-x-0 -inset-y-[8%]">
      {image.mobileUrl ? <CloudImage src={image.mobileUrl} alt={image.alt} fill sizes="100vw" className="object-cover md:hidden" /> : null}
      <CloudImage src={image.url} alt={image.alt} fill sizes={sizes} className={cn('object-cover', image.mobileUrl && 'hidden md:block')} />
    </div>
  </Parallax>
);

const BannerCopy = ({ section, locale, storeOpen, headingId }: SectionProps<'banner'>): ReactNode => {
  const tone = TONES[section.tone];
  return (
    <Reveal className="flex max-w-md flex-col items-start">
      {section.eyebrow ? <p className={cn('mb-3 text-sm font-semibold tracking-wide', tone.eyebrow)}>{section.eyebrow}</p> : null}
      <h2 id={headingId} className={cn('type-h1 text-balance', tone.title)}>
        {section.title}
      </h2>
      {section.body ? <p className={cn('mt-3 type-body-l', tone.body)}>{section.body}</p> : null}
      <CtaLink cta={section.cta} locale={locale} storeOpen={storeOpen} arrow className={cn('mt-7', tone.button)} />
    </Reveal>
  );
};

/** Copy on the tone beside the picture; the picture comes first on phones. */
const SplitBanner = (props: SectionProps<'banner'>): ReactNode => (
  <section aria-labelledby={props.headingId} className={cn('grid overflow-hidden rounded-xl shadow-sm md:grid-cols-2', TONES[props.section.tone].surface)}>
    <div className="flex items-center px-6 py-10 sm:px-10 md:py-14">
      <BannerCopy {...props} />
    </div>
    <MaskReveal className="relative order-first aspect-[4/3] overflow-hidden md:order-none md:aspect-auto md:min-h-80">
      <BannerPicture image={props.section.image} sizes={SPLIT_SIZES} />
    </MaskReveal>
  </section>
);

/**
 * Copy over the picture. The tone fades up from the bottom on phones and in
 * from the reading-start side on wider screens, so the text always sits on
 * solid colour.
 */
const OverlayBanner = (props: SectionProps<'banner'>): ReactNode => {
  const tone = TONES[props.section.tone];
  return (
    <section
      aria-labelledby={props.headingId}
      className={cn('relative isolate flex min-h-[28rem] overflow-hidden rounded-xl shadow-sm md:min-h-96 md:items-center', tone.surface)}
    >
      <BannerPicture image={props.section.image} sizes={OVERLAY_SIZES} />
      <div
        aria-hidden
        className={cn('absolute inset-0 bg-linear-to-t from-35% to-transparent md:bg-linear-to-r md:from-30% md:to-75% md:rtl:bg-linear-to-l', tone.scrim)}
      />
      <div className="relative mt-auto px-6 py-10 sm:px-10 md:mt-0 md:py-14">
        <BannerCopy {...props} />
      </div>
    </section>
  );
};

export const BannerSection = (props: SectionProps<'banner'>): ReactNode =>
  props.section.layout === 'split' ? <SplitBanner {...props} /> : <OverlayBanner {...props} />;
