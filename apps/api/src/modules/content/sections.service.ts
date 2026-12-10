import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminSection, ContentCampaignOption, ContentCategoryOption, ContentProductOption } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { SINGLETON_KINDS, imagePublicIds, parseSectionConfig, type SectionConfig, type SectionKind } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { statusOf } from '../discounts/discounts-admin.service.js';
import { MediaStorage } from '../media/media-storage.js';
import { mediaUrlsOf } from '../media/media-urls.js';
import type { CreateSectionDto, UpdateSectionDto } from './sections.dto.js';

const TRANSACTION_TIMEOUT_MS = 10_000;
const PRODUCT_OPTIONS_LIMIT = 20;
const CAMPAIGN_TARGETS = ['store', 'categories', 'products'];
const CHOOSABLE_CAMPAIGN = { method: 'automatic', appliesTo: { in: CAMPAIGN_TARGETS }, slug: { not: null }, endsAt: { not: null }, deletedAt: null } satisfies Prisma.DiscountWhereInput;
const SECTIONS_LOCK = 'nuvora:content:sections';

const PICKABLE_PRODUCT = { deletedAt: null, status: { in: ['active', 'draft'] } } satisfies Prisma.ProductWhereInput;
const PRODUCT_OPTION_SELECT = {
  id: true,
  status: true,
  translations: { select: { locale: true, title: true, slug: true } },
  media: { where: { kind: 'image' }, orderBy: { position: 'asc' }, take: 1, select: { kind: true, storage: true, storageKey: true, url: true } },
} satisfies Prisma.ProductSelect;

type Tx = Prisma.TransactionClient;
type ProductOptionRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_OPTION_SELECT }>;
type SectionRow = Prisma.HomepageSectionGetPayload<object>;

export type SectionActor = { actorId: string; ipAddress: string | null };

type Checked = { kind: SectionKind; config: SectionConfig; publicIds: string[] };

/** The Arabic title when there is one; a product without any translation is not offered. Pictures are the small size the picker shows. */
const toProductOption =
  (storage: MediaStorage) =>
  (row: ProductOptionRow): ContentProductOption[] => {
    const chosen = row.translations.find((entry) => entry.locale === 'ar') ?? row.translations[0];
    const image = row.media[0];
    return chosen ? [{ id: row.id, title: chosen.title, slug: chosen.slug, status: row.status, imageUrl: image ? mediaUrlsOf(storage, image).thumbnail : null }] : [];
  };

/** Preview addresses of the images a stored config references, for the admin forms. */
const imageUrlsOf = (row: SectionRow, storage: MediaStorage): Record<string, string> => {
  const parsed = parseSectionConfig(row.kind, row.config);
  if (!parsed.ok) return {};
  return Object.fromEntries(imagePublicIds(parsed.kind, parsed.config).map((publicId) => [publicId, storage.deliveryUrl('image', publicId)]));
};

const toAdmin = (row: SectionRow, storage: MediaStorage): AdminSection => ({
  id: row.id,
  kind: row.kind as SectionKind,
  config: row.config,
  imageUrls: imageUrlsOf(row, storage),
  position: row.position,
  isActive: row.isActive,
  startsAt: row.startsAt?.toISOString() ?? null,
  endsAt: row.endsAt?.toISOString() ?? null,
  updatedAt: row.updatedAt.toISOString(),
});

const toJsonConfig = (config: SectionConfig): Prisma.InputJsonValue => config as unknown as Prisma.InputJsonValue;

const schedule = (startsAt: Date | null, endsAt: Date | null): void => {
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new BadRequestException({ message: 'The end must be after the start', code: 'invalid_schedule' });
  }
};

const toDate = (value: string | null | undefined): Date | null | undefined => (value === undefined || value === null ? value : new Date(value));

/** The sections of the storefront home page, in order, with their schedule. */
@Injectable()
export class SectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: MediaStorage,
  ) {}

  async list(): Promise<AdminSection[]> {
    return (await this.prisma.homepageSection.findMany({ orderBy: [{ position: 'asc' }, { id: 'asc' }] })).map((row) => toAdmin(row, this.storage));
  }

  /** Every category, parents before their children, as the collection tiles' picker lists them. */
  async categoryOptions(): Promise<ContentCategoryOption[]> {
    const rows = await this.prisma.category.findMany({
      select: { id: true, parentId: true, isActive: true, imageUrl: true, translations: { select: { locale: true, name: true, slug: true } } },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const byParent = rows.reduce((groups, row) => groups.set(row.parentId, [...(groups.get(row.parentId) ?? []), row]), new Map<string | null, typeof rows>());
    const nameIn = (row: (typeof rows)[number], locale: string): string | null => row.translations.find((entry) => entry.locale === locale)?.name ?? null;
    const flatten = (row: (typeof rows)[number], depth: number): ContentCategoryOption[] => [
      { id: row.id, depth, slug: row.translations.find((entry) => entry.locale === 'ar')?.slug ?? null, isActive: row.isActive, imageUrl: row.imageUrl, name: { ar: nameIn(row, 'ar') ?? '', fr: nameIn(row, 'fr'), en: nameIn(row, 'en') } },
      ...(byParent.get(row.id) ?? []).flatMap((child) => flatten(child, depth + 1)),
    ];
    return (byParent.get(null) ?? []).flatMap((row) => flatten(row, 0));
  }

  /** The campaigns a spotlight can point at (automatic, with a page and an end), newest first. */
  async campaignOptions(): Promise<ContentCampaignOption[]> {
    const now = new Date();
    const rows = await this.prisma.discount.findMany({
      where: CHOOSABLE_CAMPAIGN,
      select: { id: true, name: true, slug: true, isActive: true, startsAt: true, endsAt: true, usageLimit: true, usageCount: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.flatMap((row) => {
      if (!row.slug || !row.endsAt) return [];
      return [{ id: row.id, name: row.name, slug: row.slug, status: statusOf(row, now), startsAt: row.startsAt?.toISOString() ?? null, endsAt: row.endsAt.toISOString() }];
    });
  }

  /** Products (published or draft) whose title or slug contains `q` in any language, newest first. */
  async productOptions(q: string): Promise<ContentProductOption[]> {
    const term = q.trim();
    const rows = await this.prisma.product.findMany({
      where: {
        ...PICKABLE_PRODUCT,
        ...(term
          ? { translations: { some: { OR: [{ title: { contains: term, mode: 'insensitive' } }, { slug: { contains: term, mode: 'insensitive' } }] } } }
          : {}),
      },
      select: PRODUCT_OPTION_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PRODUCT_OPTIONS_LIMIT,
    });
    return rows.flatMap(toProductOption(this.storage));
  }

  /** Exactly these products, in the given order; ids that are unknown or no longer pickable are dropped. */
  async productsByIds(ids: readonly string[]): Promise<ContentProductOption[]> {
    const unique = [...new Set(ids)];
    const rows = await this.prisma.product.findMany({ where: { ...PICKABLE_PRODUCT, id: { in: unique } }, select: PRODUCT_OPTION_SELECT });
    const byId = new Map(rows.flatMap(toProductOption(this.storage)).map((option) => [option.id, option]));
    return unique.flatMap((id) => byId.get(id) ?? []);
  }

  async create(input: CreateSectionDto, actor: SectionActor): Promise<AdminSection> {
    const checked = await this.check(input.kind, input.config);
    const startsAt = toDate(input.startsAt) ?? null;
    const endsAt = toDate(input.endsAt) ?? null;
    schedule(startsAt, endsAt);
    return this.prisma.$transaction(
      async (tx) => {
        await this.lock(tx);
        await this.requireFreeSingleton(tx, checked.kind);
        const row = await tx.homepageSection.create({
          data: { kind: checked.kind, config: toJsonConfig(checked.config), position: await this.nextPosition(tx), isActive: input.isActive ?? true, startsAt, endsAt },
        });
        await this.attach(tx, checked.publicIds);
        await this.audit.record(
          { ...actor, action: 'content.section_created', entityType: 'homepage_section', entityId: row.id, after: { id: row.id, kind: row.kind, position: row.position } },
          tx,
        );
        return toAdmin(row, this.storage);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  async update(id: string, input: UpdateSectionDto, actor: SectionActor): Promise<AdminSection> {
    const existing = await this.requireRow(this.prisma, id);
    const kind = existing.kind as SectionKind;
    const checked = input.config === undefined ? null : await this.check(kind, input.config);
    const startsAt = input.startsAt === undefined ? existing.startsAt : toDate(input.startsAt) ?? null;
    const endsAt = input.endsAt === undefined ? existing.endsAt : toDate(input.endsAt) ?? null;
    schedule(startsAt, endsAt);
    const data: Prisma.HomepageSectionUpdateInput = {
      ...(checked ? { config: toJsonConfig(checked.config) } : {}),
      ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      ...(input.startsAt === undefined ? {} : { startsAt }),
      ...(input.endsAt === undefined ? {} : { endsAt }),
    };
    return this.prisma.$transaction(
      async (tx) => {
        await this.requireRow(tx, id);
        const row = await tx.homepageSection.update({ where: { id }, data });
        if (checked) await this.attach(tx, checked.publicIds);
        await this.audit.record(
          {
            ...actor,
            action: 'content.section_updated',
            entityType: 'homepage_section',
            entityId: id,
            after: { id, kind, changed: Object.entries(input).filter(([, value]) => value !== undefined).map(([key]) => key) },
          },
          tx,
        );
        return toAdmin(row, this.storage);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  async remove(id: string, actor: SectionActor): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const row = await this.requireRow(tx, id);
        await tx.homepageSection.delete({ where: { id } });
        await this.audit.record({ ...actor, action: 'content.section_deleted', entityType: 'homepage_section', entityId: id, before: { id, kind: row.kind } }, tx);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  /** `ids` must be exactly the current sections; the first becomes position 0. */
  async reorder(ids: readonly string[], actor: SectionActor): Promise<AdminSection[]> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.lock(tx);
        const current = await tx.homepageSection.findMany({ select: { id: true } });
        const given = new Set(ids);
        const exact = given.size === ids.length && current.length === ids.length && current.every((row) => given.has(row.id));
        if (!exact) throw new BadRequestException({ message: 'The order must list every section exactly once', code: 'order_mismatch' });
        await Promise.all(ids.map((id, position) => tx.homepageSection.update({ where: { id }, data: { position } })));
        await this.audit.record({ ...actor, action: 'content.sections_reordered', entityType: 'homepage_section', entityId: 'home', after: { ids: [...ids] } }, tx);
        return (await tx.homepageSection.findMany({ orderBy: { position: 'asc' } })).map((row) => toAdmin(row, this.storage));
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  /** One-time import of the initial layout; refused as soon as any section exists. */
  async bulk(inputs: readonly CreateSectionDto[], actor: SectionActor): Promise<AdminSection[]> {
    const checks = await Promise.all(
      inputs.map(async (input, index) => {
        try {
          return { checked: await this.check(input.kind, input.config), input };
        } catch (error: unknown) {
          if (error instanceof BadRequestException) throw withIndex(error, index);
          throw error;
        }
      }),
    );
    const singletons = SINGLETON_KINDS.filter((kind) => checks.filter(({ checked }) => checked.kind === kind).length > 1);
    if (singletons.length > 0) throw new ConflictException({ message: `Only one ${singletons.join(', ')} section is allowed`, code: 'singleton_kind' });
    return this.prisma.$transaction(
      async (tx) => {
        await this.lock(tx);
        if ((await tx.homepageSection.count()) > 0) throw new ConflictException({ message: 'The home page is already configured', code: 'already_configured' });
        const rows = await Promise.all(
          checks.map(({ checked, input }, position) => {
            const startsAt = toDate(input.startsAt) ?? null;
            const endsAt = toDate(input.endsAt) ?? null;
            schedule(startsAt, endsAt);
            return tx.homepageSection.create({
              data: { kind: checked.kind, config: toJsonConfig(checked.config), position, isActive: input.isActive ?? true, startsAt, endsAt },
            });
          }),
        );
        await this.attach(tx, checks.flatMap(({ checked }) => checked.publicIds));
        await this.audit.record(
          { ...actor, action: 'content.sections_imported', entityType: 'homepage_section', entityId: 'home', after: { ids: rows.map((row) => row.id), count: rows.length } },
          tx,
        );
        return rows.map((row) => toAdmin(row, this.storage));
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  /** Validates kind and config, and that every image was signed by us in our folder. */
  private async check(kind: string, config: unknown): Promise<Checked> {
    const parsed = parseSectionConfig(kind, config);
    if (!parsed.ok) throw new BadRequestException({ message: 'Invalid section', code: 'invalid_section', issues: parsed.issues });
    if (parsed.kind === 'campaign_spotlight') await this.requireChoosableCampaign((parsed.config as SectionConfig<'campaign_spotlight'>).campaignId);
    const publicIds = [...new Set(imagePublicIds(parsed.kind, parsed.config))];
    const known = await this.prisma.cloudinaryUpload.findMany({ where: { publicId: { in: publicIds } }, select: { publicId: true } });
    const knownIds = new Set(known.map((upload) => upload.publicId));
    const folder = `${this.storage.folder}/`;
    const unknown = publicIds.filter((publicId) => !knownIds.has(publicId) || !publicId.startsWith(folder));
    if (unknown.length > 0) {
      throw new BadRequestException({ message: 'An image was not uploaded through NUVORA', code: 'unknown_upload', publicIds: unknown });
    }
    return { kind: parsed.kind, config: parsed.config, publicIds };
  }

  private async requireChoosableCampaign(id: string): Promise<void> {
    if ((await this.prisma.discount.count({ where: { id, ...CHOOSABLE_CAMPAIGN } })) > 0) return;
    throw new BadRequestException({
      message: 'Invalid section',
      code: 'invalid_section',
      issues: [{ path: 'campaignId', message: 'Choose a campaign with a page and an end date' }],
    });
  }

  private async attach(tx: Tx, publicIds: readonly string[]): Promise<void> {
    if (publicIds.length === 0) return;
    await tx.cloudinaryUpload.updateMany({ where: { publicId: { in: [...publicIds] }, attachedAt: null }, data: { attachedAt: new Date() } });
  }

  private async lock(tx: Tx): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${SECTIONS_LOCK}))`;
  }

  private async nextPosition(tx: Tx): Promise<number> {
    const last = await tx.homepageSection.aggregate({ _max: { position: true } });
    return (last._max.position ?? -1) + 1;
  }

  private async requireFreeSingleton(tx: Tx, kind: SectionKind): Promise<void> {
    if (!SINGLETON_KINDS.includes(kind)) return;
    if ((await tx.homepageSection.count({ where: { kind } })) > 0) {
      throw new ConflictException({ message: `Only one ${kind} section is allowed`, code: 'singleton_kind' });
    }
  }

  private async requireRow(client: Pick<Tx, 'homepageSection'>, id: string): Promise<SectionRow> {
    const row = await client.homepageSection.findUnique({ where: { id } });
    if (!row) throw new NotFoundException({ message: 'Section not found', code: 'section_not_found' });
    return row;
  }
}

/** Tells which entry of a bulk import was refused. */
const withIndex = (error: BadRequestException, index: number): BadRequestException => {
  const body = error.getResponse();
  const details = typeof body === 'object' ? body : { message: String(body) };
  const issues = 'issues' in details && Array.isArray(details.issues) ? (details.issues as object[]).map((issue) => ({ index, ...issue })) : [{ index }];
  return new BadRequestException({ ...details, issues });
};

