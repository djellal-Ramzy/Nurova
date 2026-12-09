import type { PublicSection } from '@nuvora/contracts';
import { localizePath, type Locale } from '@/i18n/config';

type HeroSection = Extract<PublicSection, { kind: 'hero' }>;

/** Sections that list the catalogue; they have nothing to show before the store opens. */
const CATALOG_KINDS: ReadonlySet<PublicSection['kind']> = new Set(['collections', 'categories', 'new_arrivals', 'campaign_spotlight', 'product_rail']);
const SHOP_PATH = '/shop';
/** Sections drawn on their own card; only these can ride over the hero band (a bare heading there would be unreadable). */
const CARD_KINDS: ReadonlySet<PublicSection['kind']> = new Set(['collections', 'categories', 'new_arrivals', 'campaign_spotlight', 'product_rail', 'steps', 'help_cta', 'banner']);
/** The built-in "how it works" link targets the steps section by this id. */
const STEPS_ANCHOR = 'how-it-works';

/** Collection tiles whose categories were all hidden or deleted leave nothing to show. */
const hasContent = (section: PublicSection): boolean => section.kind !== 'collections' || section.items.length > 0;

export const visibleSections = (sections: readonly PublicSection[], storeOpen: boolean): PublicSection[] =>
  sections.filter((section) => hasContent(section) && (storeOpen || !CATALOG_KINDS.has(section.kind)));

/** Without a hero the page has no visible h1, so a visually hidden one names it. */
export const needsHiddenHeading = (sections: readonly PublicSection[]): boolean => !sections.some((section) => section.kind === 'hero');

export const sectionAnchor = (section: PublicSection): string => (section.kind === 'steps' ? STEPS_ANCHOR : `section-${section.id}`);

/** Content stores site paths without a language; anchors and full URLs pass through. */
export const hrefFor = (locale: Locale, href: string): string => (href.startsWith('/') ? localizePath(locale, href) : href);

const isCatalogHref = (href: string): boolean =>
  href === SHOP_PATH || href.startsWith(`${SHOP_PATH}/`) || href.startsWith(`${SHOP_PATH}?`);

/** A link into the catalogue would lead nowhere while the store is closed. */
export const ctaVisible = (href: string, storeOpen: boolean): boolean => storeOpen || !isCatalogHref(href);

export type HomeBlock =
  | { type: 'hero'; section: HeroSection; overlapped: boolean }
  | { type: 'run'; sections: PublicSection[]; overHero: boolean };

const appendSection = (blocks: HomeBlock[], section: PublicSection): HomeBlock[] => {
  const last = blocks.at(-1);
  if (section.kind === 'hero') return [...blocks, { type: 'hero', section, overlapped: false }];
  if (last?.type === 'run') return [...blocks.slice(0, -1), { ...last, sections: [...last.sections, section] }];
  return [...blocks, { type: 'run', sections: [section], overHero: last?.type === 'hero' && CARD_KINDS.has(section.kind) }];
};

/** A hero whose next run opens with a card lets that run ride up over its lower edge. */
const markOverlap = (block: HomeBlock, index: number, blocks: readonly HomeBlock[]): HomeBlock => {
  const next = blocks[index + 1];
  return block.type === 'hero' ? { ...block, overlapped: next?.type === 'run' && next.overHero } : block;
};

/**
 * Splits the page into full-bleed hero bands and runs of the other sections,
 * which share one centred column.
 */
export const groupSections = (sections: readonly PublicSection[]): HomeBlock[] =>
  sections.reduce<HomeBlock[]>(appendSection, []).map(markOverlap);
