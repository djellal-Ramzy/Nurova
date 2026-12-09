import type { ContentLocaleKey } from './catalog-admin.js';
import type { PublicCampaign } from './discounts.js';

export type PageKey = 'about' | 'faq' | 'delivery_returns' | 'privacy' | 'terms' | 'contact';
export type SectionKind =
  | 'hero'
  | 'collections'
  | 'categories'
  | 'new_arrivals'
  | 'steps'
  | 'promises'
  | 'help_cta'
  | 'banner'
  | 'campaign_spotlight'
  | 'product_rail';

export type ProductRailSource = 'best_sellers' | 'on_sale' | 'category' | 'picked';

export type PageTranslationInput = {
  title: string;
  body: string;
  seoTitle?: string;
  seoDescription?: string;
};

export type AdminPageSummary = {
  key: PageKey;
  isActive: boolean;
  locales: ContentLocaleKey[];
  updatedAt: string | null;
};

export type AdminPage = {
  key: PageKey;
  isActive: boolean;
  translations: Partial<Record<ContentLocaleKey, PageTranslationInput>>;
  updatedAt: string | null;
};

export type PublicPage = {
  key: PageKey;
  locale: ContentLocaleKey;
  title: string;
  body: string;
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: string;
};

/** A catalogue category that a homepage collection tile can point at, in tree order (back office). */
export type ContentCategoryOption = {
  id: string;
  /** 0 for a top-level category. */
  depth: number;
  /** The Arabic slug: what the shop page of this category is called. */
  slug: string | null;
  name: { ar: string; fr: string | null; en: string | null };
  isActive: boolean;
  imageUrl: string | null;
};

/** A campaign a homepage spotlight can point at (back office). */
export type ContentCampaignOption = {
  id: string;
  name: string;
  slug: string;
  status: 'scheduled' | 'live' | 'ended' | 'stopped';
  startsAt: string | null;
  endsAt: string;
};

/** A product a homepage product row can pick (back office). */
export type ContentProductOption = {
  id: string;
  title: string;
  slug: string;
  status: string;
  imageUrl: string | null;
};

export type AdminSection = {
  id: string;
  kind: SectionKind;
  config: unknown;
  /** Preview address of every image the config references, by publicId. */
  imageUrls: Record<string, string>;
  position: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  updatedAt: string;
};

export type PublicImage = { url: string; mobileUrl?: string; width: number; height: number; alt: string };
export type PublicCta = { label: string; href: string };
export type PublicPromiseIcon =
  | 'receipt-text'
  | 'lock-keyhole'
  | 'languages'
  | 'badge-check'
  | 'truck'
  | 'shield-check'
  | 'phone'
  | 'wallet';

type SectionBase = { id: string };

export type PublicSection =
  | (SectionBase & {
      kind: 'hero';
      eyebrow: string | null;
      title: string;
      lead: string;
      primaryCta: PublicCta;
      secondaryCta: PublicCta | null;
      image: PublicImage | null;
    })
  | (SectionBase & {
      kind: 'collections';
      title: string;
      /** A category tile takes its name, link and picture from the catalogue; a link tile carries its own. */
      items: { source: 'category' | 'link'; label: string; note: string | null; href: string; image: PublicImage | null }[];
    })
  | (SectionBase & { kind: 'categories'; title: string })
  | (SectionBase & { kind: 'new_arrivals'; title: string; count: number })
  | (SectionBase & { kind: 'steps'; title: string; items: { title: string; body: string }[] })
  | (SectionBase & {
      kind: 'promises';
      title: string;
      items: { icon: PublicPromiseIcon; title: string; body: string }[];
    })
  | (SectionBase & {
      kind: 'help_cta';
      title: string;
      body: string;
      primaryCta: PublicCta;
      secondaryCta: PublicCta | null;
    })
  | (SectionBase & {
      kind: 'banner';
      eyebrow: string | null;
      title: string;
      body: string | null;
      cta: PublicCta | null;
      image: PublicImage;
      tone: 'spruce' | 'aurora' | 'dawn' | 'bone';
      layout: 'split' | 'overlay';
    })
  | (SectionBase & { kind: 'campaign_spotlight'; title: string; campaign: PublicCampaign; count: number })
  | (SectionBase & {
      kind: 'product_rail';
      title: string;
      source: ProductRailSource;
      count: number;
      seeAll: boolean;
      categorySlug: string | null;
      productIds: string[];
    });

export type PublicHome = { configured: boolean; sections: PublicSection[] };
