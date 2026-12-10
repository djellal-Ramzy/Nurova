import { z } from 'zod';
import type { ContentLocale } from './catalog.js';

export const PAGE_KEYS = ['about', 'faq', 'delivery_returns', 'privacy', 'terms', 'contact'] as const;
export type PageKey = (typeof PAGE_KEYS)[number];

export const PAGE_ROUTE: Record<PageKey, string> = {
  about: 'about',
  faq: 'faq',
  delivery_returns: 'delivery-returns',
  privacy: 'privacy',
  terms: 'terms',
  contact: 'contact',
};

export const PAGE_LIMITS = { title: 120, body: 20000, seoTitle: 70, seoDescription: 160 } as const;

export const SECTION_KINDS = [
  'hero',
  'collections',
  'categories',
  'new_arrivals',
  'steps',
  'promises',
  'help_cta',
  'banner',
  'campaign_spotlight',
  'product_rail',
] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

/** Kinds that may appear at most once on the home page. */
export const SINGLETON_KINDS: readonly SectionKind[] = ['hero', 'steps'];

export const PROMISE_ICONS = [
  'receipt-text',
  'lock-keyhole',
  'languages',
  'badge-check',
  'truck',
  'shield-check',
  'phone',
  'wallet',
] as const;
export type PromiseIcon = (typeof PROMISE_ICONS)[number];

export const BANNER_TONES = ['spruce', 'aurora', 'dawn', 'bone'] as const;
export const BANNER_LAYOUTS = ['split', 'overlay'] as const;

const TEXT_LIMITS = {
  eyebrow: 60,
  title: 120,
  lead: 400,
  body: 600,
  label: 60,
  note: 120,
  alt: 160,
  publicId: 200,
  href: 500,
} as const;

const COLLECTION_ITEMS = { min: 1, max: 4 } as const;
const REPEATABLE_ITEMS = { min: 2, max: 6 } as const;
export const NEW_ARRIVALS_COUNT = { min: 4, max: 12, fallback: 8 } as const;
export const PRODUCT_RAIL_SOURCES = ['best_sellers', 'on_sale', 'category', 'picked'] as const;
export type ProductRailSource = (typeof PRODUCT_RAIL_SOURCES)[number];
export const RAIL_PRODUCT_IDS = { min: 1, max: 24 } as const;

/** How many items each repeatable section holds. */
export const SECTION_ITEM_LIMITS = { collections: COLLECTION_ITEMS, steps: REPEATABLE_ITEMS, promises: REPEATABLE_ITEMS } as const;

// An in-site path ("/shop", "/shop#top"), an in-page anchor ("#how-it-works") or an https URL.
// Matches "/shop", "/shop#top", "#how-it-works", "https://nuvora.dz/x"; rejects "//evil.com", "javascript:alert(1)", "http://x.dz", "mailto:a@b".
// https://regex101.com/?flavor=javascript&regex=%5E%28%3F%3A%5C%2F%28%3F!%5B%2F%5C%5C%5D%29%5B%5E%5Cs%5C%5C%5D*%7C%23%5B%5E%5Cs%5C%5C%5D%2B%7Chttps%3A%5C%2F%5C%2F%5B%5E%5Cs%5C%5C%5D%2B%29%24&flags=gm&testString=%2Fshop%0A%2Fshop%23top%0A%23how-it-works%0Ahttps%3A%2F%2Fnuvora.dz%2Fx%0A%2F%2Fevil.com%0Ajavascript%3Aalert(1)%0Ahttp%3A%2F%2Fx.dz%0Amailto%3Aa%40b
export const SAFE_CONTENT_HREF = /^(?:\/(?![/\\])[^\s\\]*|#[^\s\\]+|https:\/\/[^\s\\]+)$/;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? undefined : value))
    .optional();

type LocalizedTextShape = Record<ContentLocale, z.ZodTypeAny>;

/** `{ ar, fr?, en? }`: Arabic required, others optional (empty becomes absent). */
export const localizedText = (max: number) =>
  z.object({
    ar: z.string().trim().min(1).max(max),
    fr: optionalText(max),
    en: optionalText(max),
  } satisfies LocalizedTextShape);

export const hrefSchema = z.string().trim().max(TEXT_LIMITS.href).regex(SAFE_CONTENT_HREF);

export const contentImageSchema = z.object({
  publicId: z.string().trim().min(1).max(TEXT_LIMITS.publicId),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  alt: localizedText(TEXT_LIMITS.alt),
});

type CollectionItemShape = { category?: string | undefined; label?: unknown; href?: string | undefined };

/** A tile without a category is a plain link: it needs its own name and address. */
const requireLinkWithoutCategory = (item: CollectionItemShape, context: z.RefinementCtx): void => {
  if (item.category) return;
  if (!item.label) context.addIssue({ code: 'custom', path: ['label', 'ar'], message: 'A tile without a category needs a name' });
  if (!item.href) context.addIssue({ code: 'custom', path: ['href'], message: 'A tile without a category needs a link' });
};

type RailShape = { source: ProductRailSource; categoryId?: string | undefined; productIds?: string[] | undefined };

/** Each rail source needs its own fields and refuses the others'. */
const requireRailFieldsForSource = (rail: RailShape, context: z.RefinementCtx): void => {
  if (rail.source !== 'category' && rail.categoryId) {
    context.addIssue({ code: 'custom', path: ['categoryId'], message: 'Only a category row has a category' });
  }
  if (rail.source === 'category' && !rail.categoryId) {
    context.addIssue({ code: 'custom', path: ['categoryId'], message: 'A category row needs a category' });
  }
  if (rail.source !== 'picked') {
    if (rail.productIds) context.addIssue({ code: 'custom', path: ['productIds'], message: 'Only a picked row lists products' });
    return;
  }
  if (!rail.productIds) {
    context.addIssue({ code: 'custom', path: ['productIds'], message: 'A picked row needs products' });
    return;
  }
  if (new Set(rail.productIds).size !== rail.productIds.length) {
    context.addIssue({ code: 'custom', path: ['productIds'], message: 'A product can only be picked once' });
  }
};

const ctaSchema = z.object({ label: localizedText(TEXT_LIMITS.label), href: hrefSchema });
const titleText = localizedText(TEXT_LIMITS.title);

export const sectionConfigSchemas = {
  hero: z.object({
    eyebrow: localizedText(TEXT_LIMITS.eyebrow).optional(),
    title: titleText,
    lead: localizedText(TEXT_LIMITS.lead),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema.optional(),
    image: contentImageSchema.optional(),
  }),
  collections: z.object({
    title: titleText,
    items: z
      .array(
        z
          .object({
            /** A catalogue category id: the tile then takes its name, link and picture from it. */
            category: z.uuid().optional(),
            /** For a category tile, a name that replaces the category's own. */
            label: localizedText(TEXT_LIMITS.label).optional(),
            note: localizedText(TEXT_LIMITS.note).optional(),
            href: hrefSchema.optional(),
            image: contentImageSchema.optional(),
          })
          .superRefine(requireLinkWithoutCategory),
      )
      .min(COLLECTION_ITEMS.min)
      .max(COLLECTION_ITEMS.max),
  }),
  categories: z.object({ title: titleText }),
  new_arrivals: z.object({
    title: titleText,
    count: z.number().int().min(NEW_ARRIVALS_COUNT.min).max(NEW_ARRIVALS_COUNT.max).default(NEW_ARRIVALS_COUNT.fallback),
  }),
  steps: z.object({
    title: titleText,
    items: z
      .array(z.object({ title: localizedText(TEXT_LIMITS.title), body: localizedText(TEXT_LIMITS.body) }))
      .min(REPEATABLE_ITEMS.min)
      .max(REPEATABLE_ITEMS.max),
  }),
  promises: z.object({
    title: titleText,
    items: z
      .array(
        z.object({
          icon: z.enum(PROMISE_ICONS),
          title: localizedText(TEXT_LIMITS.title),
          body: localizedText(TEXT_LIMITS.body),
        }),
      )
      .min(REPEATABLE_ITEMS.min)
      .max(REPEATABLE_ITEMS.max),
  }),
  help_cta: z.object({
    title: titleText,
    body: localizedText(TEXT_LIMITS.body),
    primaryCta: ctaSchema,
    secondaryCta: ctaSchema.optional(),
  }),
  banner: z.object({
    eyebrow: localizedText(TEXT_LIMITS.eyebrow).optional(),
    title: titleText,
    body: localizedText(TEXT_LIMITS.body).optional(),
    cta: ctaSchema.optional(),
    image: contentImageSchema,
    mobileImage: contentImageSchema.optional(),
    tone: z.enum(BANNER_TONES),
    layout: z.enum(BANNER_LAYOUTS),
  }),
  campaign_spotlight: z.object({
    campaignId: z.uuid(),
    title: titleText.optional(),
    count: z.number().int().min(NEW_ARRIVALS_COUNT.min).max(NEW_ARRIVALS_COUNT.max).default(NEW_ARRIVALS_COUNT.fallback),
  }),
  product_rail: z
    .object({
      title: titleText,
      source: z.enum(PRODUCT_RAIL_SOURCES),
      categoryId: z.uuid().optional(),
      productIds: z.array(z.uuid()).min(RAIL_PRODUCT_IDS.min).max(RAIL_PRODUCT_IDS.max).optional(),
      count: z.number().int().min(NEW_ARRIVALS_COUNT.min).max(NEW_ARRIVALS_COUNT.max).default(NEW_ARRIVALS_COUNT.fallback),
      seeAll: z.boolean().default(true),
    })
    .superRefine(requireRailFieldsForSource),
} satisfies Record<SectionKind, z.ZodType>;

export type SectionConfigMap = { [K in SectionKind]: z.output<(typeof sectionConfigSchemas)[K]> };
export type SectionConfig<K extends SectionKind = SectionKind> = SectionConfigMap[K];

export type ContentIssue = { path: string; message: string };

export type ParsedSectionConfig =
  | { ok: true; kind: SectionKind; config: SectionConfig }
  | { ok: false; issues: ContentIssue[] };

export const isSectionKind = (value: string): value is SectionKind =>
  (SECTION_KINDS as readonly string[]).includes(value);

export const parseSectionConfig = (kind: string, config: unknown): ParsedSectionConfig => {
  if (!isSectionKind(kind)) return { ok: false, issues: [{ path: 'kind', message: `Unknown section kind: ${kind}` }] };
  const result = sectionConfigSchemas[kind].safeParse(config);
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    };
  }
  return { ok: true, kind, config: result.data as SectionConfig };
};

type WithImage = { image?: { publicId: string } | undefined };

const publicIdsOf = (...images: ({ publicId: string } | undefined)[]): string[] =>
  images.flatMap((image) => (image ? [image.publicId] : []));

/** Every image `publicId` referenced by a section config. */
export const imagePublicIds = (kind: SectionKind, config: SectionConfig): string[] => {
  switch (kind) {
    case 'hero':
      return publicIdsOf((config as SectionConfig<'hero'>).image);
    case 'collections':
      return (config as SectionConfig<'collections'>).items.flatMap((item: WithImage) => publicIdsOf(item.image));
    case 'banner': {
      const banner = config as SectionConfig<'banner'>;
      return publicIdsOf(banner.image, banner.mobileImage);
    }
    default:
      return [];
  }
};
