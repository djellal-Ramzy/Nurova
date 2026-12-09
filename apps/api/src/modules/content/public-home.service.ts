import { Injectable, Logger } from '@nestjs/common';
import type { ContentLocaleKey, PublicCampaign, PublicCta, PublicHome, PublicImage, PublicSection } from '@nuvora/contracts';
import { parseSectionConfig, type SectionConfig } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { pickRow } from '../catalog-public/localize.js';
import { localizedLabel } from '../discounts/discount-rules.js';
import { DiscountLookupService } from '../discounts/discount-lookup.service.js';
import { MediaStorage } from '../media/media-storage.js';

type Text = { ar: string; fr?: string | undefined; en?: string | undefined };
type Cta = { label: Text; href: string };
type Image = { publicId: string; width: number; height: number; alt: Text };
type SectionOf<K extends PublicSection['kind']> = Extract<PublicSection, { kind: K }>;
type CollectionItem = SectionConfig<'collections'>['items'][number];

/** What a category tile shows, in the visitor's language. */
type CategoryTile = { name: string; slug: string; imageUrl: string | null };
type CategoryTiles = ReadonlyMap<string, CategoryTile>;
/** The live campaigns the spotlights point at, by campaign id. */
type Campaigns = ReadonlyMap<string, PublicCampaign>;

const PATH_SEPARATOR = '/';
/** Category pictures are stored as a bare address, without their size; tiles crop them to 4:3. */
const CATEGORY_IMAGE_RATIO = { width: 4, height: 3 } as const;

const lineageOf = (path: string): string[] => path.split(PATH_SEPARATOR).filter(Boolean);

type Parsed = readonly { kind: string; config: SectionConfig }[];

const categoryIdsOf = (configs: Parsed): string[] => [
  ...new Set(
    configs.flatMap(({ kind, config }) => {
      if (kind === 'collections') return (config as SectionConfig<'collections'>).items.flatMap((item) => (item.category ? [item.category] : []));
      const railCategory = kind === 'product_rail' ? (config as SectionConfig<'product_rail'>).categoryId : undefined;
      return railCategory ? [railCategory] : [];
    }),
  ),
];

const campaignIdsOf = (configs: Parsed): string[] => [
  ...new Set(configs.flatMap(({ kind, config }) => (kind === 'campaign_spotlight' ? [(config as SectionConfig<'campaign_spotlight'>).campaignId] : []))),
];

/** The visible sections of the home page, in the visitor's language. */
@Injectable()
export class PublicHomeService {
  private readonly logger = new Logger(PublicHomeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
    private readonly discounts: DiscountLookupService,
  ) {}

  async home(locale: ContentLocaleKey, now: Date = new Date()): Promise<PublicHome> {
    const rows = await this.prisma.homepageSection.findMany({
      where: { isActive: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    const parsed = rows.flatMap((row) => {
      const result = parseSectionConfig(row.kind, row.config);
      if (!result.ok) {
        this.logger.warn(`Skipping homepage section ${row.id}: its config no longer parses (${result.issues.map((issue) => issue.path).join(', ')})`);
        return [];
      }
      return [{ id: row.id, kind: result.kind, config: result.config }];
    });
    const [tiles, campaigns] = await Promise.all([this.categoryTiles(categoryIdsOf(parsed), locale), this.liveCampaigns(campaignIdsOf(parsed), locale, now)]);
    const sections = parsed.flatMap(({ id, kind, config }) => {
      const section = this.resolve(id, kind, config, locale, { tiles, campaigns });
      return section ? [section] : [];
    });
    return { configured: sections.length > 0, sections };
  }

  /** The referenced campaigns that are live now, in the visitor's language. */
  private async liveCampaigns(ids: readonly string[], locale: ContentLocaleKey, now: Date): Promise<Campaigns> {
    const found = await Promise.all(ids.map(async (id) => [id, await this.discounts.liveCampaignById(id, now)] as const));
    return new Map(
      found.flatMap(([id, live]) =>
        live
          ? [
              [
                id,
                {
                  slug: live.slug,
                  title: localizedLabel(live.label, locale),
                  bannerUrl: live.bannerUrl,
                  startsAt: live.startsAt.toISOString(),
                  endsAt: live.endsAt.toISOString(),
                  showCountdown: live.showCountdown,
                },
              ] as const,
            ]
          : [],
      ),
    );
  }

  /** The referenced categories that are shown in the shop: active, with every ancestor active too. */
  private async categoryTiles(ids: readonly string[], locale: ContentLocaleKey): Promise<CategoryTiles> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.category.findMany({
      where: { id: { in: [...ids] }, isActive: true },
      select: { id: true, path: true, imageUrl: true, translations: { select: { locale: true, name: true, slug: true } } },
    });
    const ancestors = [...new Set(rows.flatMap((row) => lineageOf(row.path)))];
    const inactive = new Set(
      (await this.prisma.category.findMany({ where: { id: { in: ancestors }, isActive: false }, select: { id: true } })).map((row) => row.id),
    );
    return new Map(
      rows.flatMap((row) => {
        const chosen = pickRow(locale, row.translations);
        if (!chosen || lineageOf(row.path).some((id) => inactive.has(id))) return [];
        return [[row.id, { name: chosen.row.name, slug: chosen.row.slug, imageUrl: row.imageUrl }] as const];
      }),
    );
  }

  /**
   * One collection tile. A category tile follows the catalogue (its name unless
   * the tile renames it, its shop page, its picture unless the tile has one) and
   * disappears with the category; a link tile is shown as written.
   */
  private tile(
    item: CollectionItem,
    tiles: CategoryTiles,
    text: (value: Text) => string,
    ownImage: PublicImage | null,
  ): SectionOf<'collections'>['items'] {
    const note = item.note ? text(item.note) : null;
    if (!item.category) {
      return item.label && item.href ? [{ source: 'link', label: text(item.label), note, href: item.href, image: ownImage }] : [];
    }
    const category = tiles.get(item.category);
    if (!category) return [];
    const label = item.label ? text(item.label) : category.name;
    const categoryImage = category.imageUrl ? { url: category.imageUrl, ...CATEGORY_IMAGE_RATIO, alt: '' } : null;
    return [{ source: 'category', label, note, href: `/shop/c/${encodeURIComponent(category.slug)}`, image: ownImage ?? categoryImage }];
  }

  private resolve(id: string, kind: PublicSection['kind'], config: SectionConfig, locale: ContentLocaleKey, lookups: { tiles: CategoryTiles; campaigns: Campaigns }): PublicSection | null {
    const { tiles, campaigns } = lookups;
    const text = (value: Text): string => value[locale] ?? value.ar;
    const optional = (value: Text | undefined): string | null => (value ? text(value) : null);
    const cta = (value: Cta | undefined): PublicCta | null => (value ? { label: text(value.label), href: value.href } : null);
    const image = (value: Image | undefined, mobile?: Image): PublicImage | null =>
      value
        ? {
            url: this.storage.deliveryUrl('image', value.publicId),
            ...(mobile ? { mobileUrl: this.storage.deliveryUrl('image', mobile.publicId) } : {}),
            width: value.width,
            height: value.height,
            alt: text(value.alt),
          }
        : null;

    switch (kind) {
      case 'hero': {
        const hero = config as SectionConfig<'hero'>;
        return {
          id,
          kind,
          eyebrow: optional(hero.eyebrow),
          title: text(hero.title),
          lead: text(hero.lead),
          primaryCta: { label: text(hero.primaryCta.label), href: hero.primaryCta.href },
          secondaryCta: cta(hero.secondaryCta),
          image: image(hero.image),
        };
      }
      case 'collections': {
        const collections = config as SectionConfig<'collections'>;
        return {
          id,
          kind,
          title: text(collections.title),
          items: collections.items.flatMap((item) => this.tile(item, tiles, text, image(item.image))),
        };
      }
      case 'categories':
        return { id, kind, title: text((config as SectionConfig<'categories'>).title) };
      case 'new_arrivals': {
        const arrivals = config as SectionConfig<'new_arrivals'>;
        return { id, kind, title: text(arrivals.title), count: arrivals.count };
      }
      case 'steps': {
        const steps = config as SectionConfig<'steps'>;
        return { id, kind, title: text(steps.title), items: steps.items.map((item) => ({ title: text(item.title), body: text(item.body) })) };
      }
      case 'promises': {
        const promises = config as SectionConfig<'promises'>;
        return {
          id,
          kind,
          title: text(promises.title),
          items: promises.items.map((item) => ({ icon: item.icon, title: text(item.title), body: text(item.body) })),
        };
      }
      case 'help_cta': {
        const help = config as SectionConfig<'help_cta'>;
        return {
          id,
          kind,
          title: text(help.title),
          body: text(help.body),
          primaryCta: { label: text(help.primaryCta.label), href: help.primaryCta.href },
          secondaryCta: cta(help.secondaryCta),
        };
      }
      case 'banner': {
        const banner = config as SectionConfig<'banner'>;
        return {
          id,
          kind,
          eyebrow: optional(banner.eyebrow),
          title: text(banner.title),
          body: optional(banner.body),
          cta: cta(banner.cta),
          // The image is required by the schema, so the helper never returns null here.
          image: image(banner.image, banner.mobileImage) as PublicImage,
          tone: banner.tone,
          layout: banner.layout,
        };
      }
      case 'campaign_spotlight': {
        const spotlight = config as SectionConfig<'campaign_spotlight'>;
        const campaign = campaigns.get(spotlight.campaignId);
        return campaign ? { id, kind, title: optional(spotlight.title) ?? campaign.title, campaign, count: spotlight.count } : null;
      }
      case 'product_rail': {
        const rail = config as SectionConfig<'product_rail'>;
        const category = rail.categoryId ? tiles.get(rail.categoryId) : undefined;
        if (rail.source === 'category' && !category) return null;
        return {
          id,
          kind,
          title: text(rail.title),
          source: rail.source,
          count: rail.count,
          seeAll: rail.seeAll,
          categorySlug: category?.slug ?? null,
          productIds: rail.productIds ?? [],
        };
      }
    }
  }
}
