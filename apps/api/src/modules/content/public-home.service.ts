import { Injectable, Logger } from '@nestjs/common';
import type { ContentLocaleKey, PublicCta, PublicHome, PublicImage, PublicSection } from '@nuvora/contracts';
import { parseSectionConfig, type SectionConfig } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { pickRow } from '../catalog-public/localize.js';
import { MediaStorage } from '../media/media-storage.js';

type Text = { ar: string; fr?: string | undefined; en?: string | undefined };
type Cta = { label: Text; href: string };
type Image = { publicId: string; width: number; height: number; alt: Text };
type SectionOf<K extends PublicSection['kind']> = Extract<PublicSection, { kind: K }>;
type CollectionItem = SectionConfig<'collections'>['items'][number];

/** What a category tile shows, in the visitor's language. */
type CategoryTile = { name: string; slug: string; imageUrl: string | null };
type CategoryTiles = ReadonlyMap<string, CategoryTile>;

const PATH_SEPARATOR = '/';
/** Category pictures are stored as a bare address, without their size; tiles crop them to 4:3. */
const CATEGORY_IMAGE_RATIO = { width: 4, height: 3 } as const;

const lineageOf = (path: string): string[] => path.split(PATH_SEPARATOR).filter(Boolean);

const categoryIdsOf = (configs: readonly { kind: string; config: SectionConfig }[]): string[] => [
  ...new Set(
    configs.flatMap(({ kind, config }) =>
      kind === 'collections' ? (config as SectionConfig<'collections'>).items.flatMap((item) => (item.category ? [item.category] : [])) : [],
    ),
  ),
];

/** The visible sections of the home page, in the visitor's language. */
@Injectable()
export class PublicHomeService {
  private readonly logger = new Logger(PublicHomeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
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
    const tiles = await this.categoryTiles(categoryIdsOf(parsed), locale);
    const sections = parsed.flatMap(({ id, kind, config }) => {
      const section = this.resolve(id, kind, config, locale, tiles);
      return section ? [section] : [];
    });
    return { configured: sections.length > 0, sections };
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

  private resolve(id: string, kind: PublicSection['kind'], config: SectionConfig, locale: ContentLocaleKey, tiles: CategoryTiles): PublicSection | null {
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
      // Resolved in a later task: until then these kinds are left out of the public home.
      case 'campaign_spotlight':
      case 'product_rail':
        return null;
    }
  }
}
