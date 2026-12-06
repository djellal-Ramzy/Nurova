import { Injectable, Logger } from '@nestjs/common';
import type { ContentLocaleKey, PublicCta, PublicHome, PublicImage, PublicSection } from '@nuvora/contracts';
import { parseSectionConfig, type SectionConfig } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { MediaStorage } from '../media/media-storage.js';

type Text = { ar: string; fr?: string | undefined; en?: string | undefined };
type Cta = { label: Text; href: string };
type Image = { publicId: string; width: number; height: number; alt: Text };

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
    const sections = rows.flatMap((row) => {
      const parsed = parseSectionConfig(row.kind, row.config);
      if (!parsed.ok) {
        this.logger.warn(`Skipping homepage section ${row.id}: its config no longer parses (${parsed.issues.map((issue) => issue.path).join(', ')})`);
        return [];
      }
      return [this.resolve(row.id, parsed.kind, parsed.config, locale)];
    });
    return { configured: sections.length > 0, sections };
  }

  private resolve(id: string, kind: PublicSection['kind'], config: SectionConfig, locale: ContentLocaleKey): PublicSection {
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
          items: collections.items.map((item) => ({ label: text(item.label), note: optional(item.note), href: item.href, image: image(item.image) })),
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
    }
  }
}
