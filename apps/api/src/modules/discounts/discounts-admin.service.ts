import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CampaignDetail, CampaignListItem, CouponView, DiscountDetail, DiscountListItem, DiscountOrderRow, DiscountStatus, DiscountsPage } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import {
  GENERATED_CODE_ALPHABET,
  GENERATED_CODE_LENGTH,
  parseCouponInput,
  parseCouponUpdate,
  parseDiscountBody,
  type CampaignInput,
  type DiscountInput,
  type DiscountParsed,
} from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';
import { DiscountLookupService } from './discount-lookup.service.js';

export type Actor = { actorId: string; ipAddress: string | null };
export type DiscountKind = 'basket' | 'campaign';
export type ListQuery = { kind: DiscountKind; status?: DiscountStatus; method?: 'code' | 'automatic'; q?: string; page: number };

export const DISCOUNTS_PAGE_SIZE = 20;
const MONEY_DECIMALS = 2;
const DEFAULT_PRIORITY = 100;
const CODE_ATTEMPTS = 5;
const BASKET_TARGET = 'order';
const FIRST_ORDER_SCOPE = 'first_order';
const UNIQUE_VIOLATION = 'P2002';

export const DETAIL_INCLUDE = {
  coupons: { orderBy: { createdAt: 'asc' } },
  categories: { select: { categoryId: true }, orderBy: { categoryId: 'asc' } },
  products: { where: { role: 'target' }, select: { productId: true }, orderBy: { productId: 'asc' } },
  _count: { select: { coupons: true } },
} satisfies Prisma.DiscountInclude;

type Row = Prisma.DiscountGetPayload<{ include: typeof DETAIL_INCLUDE }>;
type Stats = { uses: Map<string, number>; units: Map<string, number>; sales: Map<string, Prisma.Decimal> };

const money = (value: Prisma.Decimal | null): string | null => value?.toFixed(MONEY_DECIMALS) ?? null;
const isoOrNull = (value: Date | null): string | null => value?.toISOString() ?? null;
const kindOf = (row: { appliesTo: string }): DiscountKind => (row.appliesTo === BASKET_TARGET ? 'basket' : 'campaign');
const invalidBody = (issues: { path: string; message: string }[]): BadRequestException =>
  new BadRequestException({ message: 'Check the highlighted fields', code: 'invalid_discount', fields: Object.fromEntries(issues.map((issue) => [issue.path, issue.message])) });
const valueOf = <T>(parsed: DiscountParsed<T>): T => {
  if (!parsed.ok) throw invalidBody(parsed.issues);
  return parsed.value;
};
const notFound = (): NotFoundException => new NotFoundException({ message: 'Discount not found', code: 'discount_not_found' });
const isUniqueViolation = (error: unknown): boolean => error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION;
const dateOrNull = (value: string | null | undefined): Date | null => (value ? new Date(value) : null);

/** Stopped first (a stopped discount never applies), then the dates, then the total limit. */
export const statusOf = (row: { isActive: boolean; startsAt: Date | null; endsAt: Date | null; usageLimit: number | null; usageCount: number }, now: Date): DiscountStatus => {
  if (!row.isActive) return 'stopped';
  if (row.startsAt && row.startsAt > now) return 'scheduled';
  if (row.endsAt && row.endsAt <= now) return 'ended';
  if (row.usageLimit !== null && row.usageCount >= row.usageLimit) return 'used_up';
  return 'live';
};

const couponView = (coupon: Row['coupons'][number]): CouponView => ({
  id: coupon.id,
  code: coupon.code,
  source: coupon.source,
  usageLimit: coupon.usageLimit,
  usageCount: coupon.usageCount,
  expiresAt: isoOrNull(coupon.expiresAt),
  isActive: coupon.isActive,
});

const basketData = (input: DiscountInput) => ({
  name: input.name,
  titleAr: input.title.ar,
  titleFr: input.title.fr ?? null,
  titleEn: input.title.en ?? null,
  method: input.method,
  valueType: input.valueType,
  value: input.valueType === 'free_shipping' ? null : (input.value ?? null),
  maxDiscountAmount: input.valueType === 'percentage' ? (input.maxDiscountAmount ?? null) : null,
  minSubtotal: input.minSubtotal ?? null,
  customerScope: input.firstOrderOnly ? FIRST_ORDER_SCOPE : 'all',
  usageLimit: input.usageLimit ?? null,
  usageLimitPerCustomer: input.usageLimitPerCustomer ?? null,
  priority: input.priority ?? DEFAULT_PRIORITY,
  startsAt: dateOrNull(input.startsAt),
  endsAt: dateOrNull(input.endsAt),
  isActive: input.isActive ?? true,
  appliesTo: BASKET_TARGET,
});

const campaignData = (input: CampaignInput) => ({
  name: input.name,
  titleAr: input.title.ar,
  titleFr: input.title.fr ?? null,
  titleEn: input.title.en ?? null,
  slug: input.slug,
  method: 'automatic',
  valueType: input.valueType,
  value: input.value,
  appliesTo: input.target,
  startsAt: new Date(input.startsAt),
  endsAt: new Date(input.endsAt),
  showCountdown: input.showCountdown ?? false,
  isActive: input.isActive ?? true,
});

/** Only the targets the campaign's kind uses are kept: a store-wide campaign has none. */
const targetsOf = (input: CampaignInput) => ({
  categories: input.target === 'categories' ? [...new Set(input.categoryIds ?? [])] : [],
  products: input.target === 'products' ? [...new Set(input.productIds ?? [])] : [],
});

/**
 * The back office for basket discounts, their codes and seasonal campaigns
 * (spec §7–8). Every change is audited; campaign changes drop the pricing
 * cache so the cart and checkout see them at once.
 */
@Injectable()
export class DiscountsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly lookup: DiscountLookupService,
  ) {}

  /** Discounts are few (hundreds at most): status needs `now` and two columns, so it is computed here and the page cut after. */
  async list(query: ListQuery): Promise<DiscountsPage<DiscountListItem | CampaignListItem>> {
    const now = new Date();
    const term = query.q?.trim();
    const rows = await this.prisma.discount.findMany({
      where: {
        deletedAt: null,
        appliesTo: query.kind === 'basket' ? BASKET_TARGET : { not: BASKET_TARGET },
        ...(query.method ? { method: query.method } : {}),
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { slug: { contains: term.toLowerCase() } }, { coupons: { some: { code: { contains: term.toUpperCase() } } } }] } : {}),
      },
      include: DETAIL_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const matching = query.status ? rows.filter((row) => statusOf(row, now) === query.status) : rows;
    const pageRows = matching.slice((query.page - 1) * DISCOUNTS_PAGE_SIZE, query.page * DISCOUNTS_PAGE_SIZE);
    const stats = await this.statsOf(pageRows.map((row) => row.id));
    return { items: pageRows.map((row) => this.listItem(row, stats, now)), total: matching.length, page: query.page, pageSize: DISCOUNTS_PAGE_SIZE };
  }

  async detail(id: string): Promise<DiscountDetail | CampaignDetail> {
    const row = await this.require(id);
    return this.detailOf(row, await this.statsOf([id]), new Date());
  }

  async create(body: unknown, actor: Actor): Promise<DiscountDetail | CampaignDetail> {
    const parsed = valueOf(parseDiscountBody(body));
    const id = await this.write(async (tx) => {
      if (parsed.kind === 'basket') return (await tx.discount.create({ data: basketData(parsed.input), select: { id: true } })).id;
      const created = await tx.discount.create({ data: campaignData(parsed.input), select: { id: true } });
      await this.setTargets(tx, created.id, parsed.input);
      return created.id;
    });
    await this.recordChange('discount.created', id, actor, { after: { kind: parsed.kind, name: parsed.input.name } });
    return this.detail(id);
  }

  /** The whole form again; the kind cannot change. Value changes reach new orders only (orders keep a snapshot). */
  async update(id: string, body: unknown, actor: Actor): Promise<DiscountDetail | CampaignDetail> {
    const current = await this.require(id);
    const parsed = valueOf(parseDiscountBody(body));
    if (parsed.kind !== kindOf(current)) throw new ConflictException({ message: 'A discount cannot become a campaign, or the other way round', code: 'kind_change' });
    await this.write(async (tx) => {
      if (parsed.kind === 'basket') {
        await tx.discount.update({ where: { id }, data: basketData(parsed.input) });
        return id;
      }
      await tx.discount.update({ where: { id }, data: campaignData(parsed.input) });
      await this.setTargets(tx, id, parsed.input);
      return id;
    });
    await this.recordChange('discount.updated', id, actor, { before: { name: current.name, value: money(current.value), isActive: current.isActive }, after: { name: parsed.input.name, isActive: parsed.input.isActive ?? true } });
    return this.detail(id);
  }

  /** Soft delete, always allowed: orders keep their rows and snapshots. */
  async remove(id: string, actor: Actor): Promise<void> {
    await this.require(id);
    await this.prisma.discount.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    this.lookup.forget();
    await this.recordChange('discount.deleted', id, actor, {});
  }

  async addCode(id: string, body: unknown, actor: Actor): Promise<CouponView> {
    const discount = await this.require(id);
    if (discount.method !== 'code' || kindOf(discount) !== 'basket') throw new ConflictException({ message: 'Only code discounts have codes', code: 'not_code_discount' });
    const input = valueOf(parseCouponInput(body));
    const coupon = await this.insertCode(id, input.code ?? null, { source: input.source?.trim() || null, usageLimit: input.usageLimit ?? null, expiresAt: dateOrNull(input.expiresAt) }, input.code ? 1 : CODE_ATTEMPTS);
    await this.recordChange('discount.code_created', id, actor, { after: { code: coupon.code, source: coupon.source } });
    return couponView(coupon);
  }

  async updateCode(id: string, codeId: string, body: unknown, actor: Actor): Promise<CouponView> {
    await this.require(id);
    const input = valueOf(parseCouponUpdate(body));
    const found = await this.prisma.coupon.findFirst({ where: { id: codeId, discountId: id } });
    if (!found) throw new NotFoundException({ message: 'Code not found', code: 'code_not_found' });
    const updated = await this.prisma.coupon.update({
      where: { id: codeId },
      data: {
        ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
        ...(input.source === undefined ? {} : { source: input.source?.trim() || null }),
        ...(input.usageLimit === undefined ? {} : { usageLimit: input.usageLimit }),
        ...(input.expiresAt === undefined ? {} : { expiresAt: dateOrNull(input.expiresAt) }),
      },
    });
    await this.recordChange('discount.code_updated', id, actor, { before: { code: found.code, isActive: found.isActive }, after: { code: updated.code, isActive: updated.isActive } });
    return couponView(updated);
  }

  /** Orders that used the discount, newest first, with what it took off each. */
  async orders(id: string, page: number): Promise<DiscountsPage<DiscountOrderRow>> {
    await this.require(id);
    const offset = (page - 1) * DISCOUNTS_PAGE_SIZE;
    const [rows, [{ count }]] = await Promise.all([
      this.prisma.$queryRaw<{ order_number: string; created_at: Date; status: string; total: Prisma.Decimal; amount: Prisma.Decimal; code: string | null }[]>`
        SELECT o.order_number, o.created_at, o.status, o.total, SUM(od.amount) AS amount, MAX(od.coupon_code) AS code
        FROM order_discounts od JOIN orders o ON o.id = od.order_id
        WHERE od.discount_id = ${id}::uuid
        GROUP BY o.id ORDER BY o.created_at DESC, o.id DESC
        LIMIT ${DISCOUNTS_PAGE_SIZE} OFFSET ${offset}`,
      this.prisma.$queryRaw<[{ count: bigint }]>`SELECT COUNT(DISTINCT order_id) AS count FROM order_discounts WHERE discount_id = ${id}::uuid`,
    ]);
    return {
      items: rows.map((row) => ({ orderNumber: row.order_number, createdAt: row.created_at.toISOString(), status: row.status, total: row.total.toFixed(MONEY_DECIMALS), amount: new Prisma.Decimal(row.amount).toFixed(MONEY_DECIMALS), code: row.code })),
      total: Number(count),
      page,
      pageSize: DISCOUNTS_PAGE_SIZE,
    };
  }

  /** Throws 404 for unknown or deleted discounts. */
  async require(id: string): Promise<Row> {
    const row = await this.prisma.discount.findFirst({ where: { id, deletedAt: null }, include: DETAIL_INCLUDE });
    if (!row) throw notFound();
    return row;
  }

  async recordChange(action: AuditAction, id: string, actor: Actor, change: { before?: Record<string, unknown>; after?: Record<string, unknown> }): Promise<void> {
    await this.audit.record({ actorId: actor.actorId, ipAddress: actor.ipAddress, action, entityType: 'discount', entityId: id, ...change });
  }

  detailOf(row: Row, stats: Stats, now: Date): DiscountDetail | CampaignDetail {
    const item = this.listItem(row, stats, now);
    if (item.kind === 'campaign') {
      return { ...item, isActive: row.isActive, categoryIds: row.categories.map((link) => link.categoryId), productIds: row.products.map((link) => link.productId) };
    }
    return {
      ...item,
      maxDiscountAmount: money(row.maxDiscountAmount),
      minSubtotal: money(row.minSubtotal),
      firstOrderOnly: row.customerScope === FIRST_ORDER_SCOPE,
      usageLimitPerCustomer: row.usageLimitPerCustomer,
      priority: row.priority,
      isActive: row.isActive,
      coupons: row.coupons.map(couponView),
    };
  }

  private listItem(row: Row, stats: Stats, now: Date): DiscountListItem | CampaignListItem {
    const title = { ar: row.titleAr ?? row.name, fr: row.titleFr, en: row.titleEn };
    const status = statusOf(row, now);
    const sales = (stats.sales.get(row.id) ?? new Prisma.Decimal(0)).toFixed(MONEY_DECIMALS);
    if (kindOf(row) === 'campaign') {
      return {
        kind: 'campaign',
        id: row.id,
        name: row.name,
        title,
        slug: row.slug ?? '',
        valueType: row.valueType as CampaignListItem['valueType'],
        value: money(row.value) ?? '0.00',
        target: row.appliesTo as CampaignListItem['target'],
        status: status === 'used_up' ? 'live' : status,
        startsAt: isoOrNull(row.startsAt) ?? '',
        endsAt: isoOrNull(row.endsAt) ?? '',
        showCountdown: row.showCountdown,
        bannerUrl: row.bannerUrl,
        units: stats.units.get(row.id) ?? 0,
        sales,
      };
    }
    return {
      kind: 'basket',
      id: row.id,
      name: row.name,
      title,
      method: row.method as DiscountListItem['method'],
      valueType: row.valueType as DiscountListItem['valueType'],
      value: money(row.value),
      status,
      startsAt: isoOrNull(row.startsAt),
      endsAt: isoOrNull(row.endsAt),
      uses: stats.uses.get(row.id) ?? 0,
      usageLimit: row.usageLimit,
      sales,
      codes: row._count.coupons,
    };
  }

  /** Uses = applied redemptions; units = campaign-priced units; sales = totals of non-cancelled orders that carry a row of the discount. */
  async statsOf(ids: readonly string[]): Promise<Stats> {
    if (ids.length === 0) return { uses: new Map(), units: new Map(), sales: new Map() };
    const list = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
    const [uses, units, sales] = await Promise.all([
      this.prisma.couponRedemption.groupBy({ by: ['discountId'], where: { discountId: { in: [...ids] }, status: 'applied' }, _count: { _all: true } }),
      this.prisma.$queryRaw<{ discount_id: string; units: bigint }[]>`
        SELECT od.discount_id, SUM(oi.quantity) AS units
        FROM order_discounts od JOIN order_items oi ON oi.id = od.order_item_id JOIN orders o ON o.id = od.order_id
        WHERE od.target = 'line' AND o.status <> 'cancelled' AND od.discount_id IN (${list})
        GROUP BY od.discount_id`,
      this.prisma.$queryRaw<{ discount_id: string; sales: Prisma.Decimal }[]>`
        SELECT used.discount_id, SUM(o.total) AS sales
        FROM (SELECT DISTINCT discount_id, order_id FROM order_discounts WHERE discount_id IN (${list})) used JOIN orders o ON o.id = used.order_id
        WHERE o.status <> 'cancelled'
        GROUP BY used.discount_id`,
    ]);
    return {
      uses: new Map(uses.map((row) => [row.discountId, row._count._all])),
      units: new Map(units.map((row) => [row.discount_id, Number(row.units)])),
      sales: new Map(sales.map((row) => [row.discount_id, new Prisma.Decimal(row.sales)])),
    };
  }

  /** Writes in one transaction; a taken slug answers 409; campaign changes reach pricing at once. */
  private async write(work: (tx: Prisma.TransactionClient) => Promise<string>): Promise<string> {
    try {
      const id = await this.prisma.$transaction(work);
      this.lookup.forget();
      return id;
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictException({ message: 'This page address is already used by another campaign', code: 'slug_taken' });
      throw error;
    }
  }

  private async setTargets(tx: Prisma.TransactionClient, id: string, input: CampaignInput): Promise<void> {
    const targets = targetsOf(input);
    await tx.discountCategory.deleteMany({ where: { discountId: id } });
    await tx.discountProduct.deleteMany({ where: { discountId: id, role: 'target' } });
    if (targets.categories.length > 0) await tx.discountCategory.createMany({ data: targets.categories.map((categoryId) => ({ discountId: id, categoryId })) });
    if (targets.products.length > 0) await tx.discountProduct.createMany({ data: targets.products.map((productId) => ({ discountId: id, productId, role: 'target' })) });
  }

  /** A typed code is tried once (taken → 409); a generated one is drawn again on the rare clash. */
  private async insertCode(discountId: string, typed: string | null, data: { source: string | null; usageLimit: number | null; expiresAt: Date | null }, attemptsLeft: number): Promise<Row['coupons'][number]> {
    const code = typed ?? generatedCode();
    try {
      return await this.prisma.coupon.create({ data: { discountId, code, ...data } });
    } catch (error: unknown) {
      if (!isUniqueViolation(error)) throw error;
      if (typed !== null || attemptsLeft <= 1) throw new ConflictException({ message: 'This code is already used', code: 'code_taken' });
      return this.insertCode(discountId, null, data, attemptsLeft - 1);
    }
  }
}

/** 8 characters from an alphabet without look-alikes (spec §7). */
export const generatedCode = (): string => Array.from({ length: GENERATED_CODE_LENGTH }, () => GENERATED_CODE_ALPHABET[randomInt(GENERATED_CODE_ALPHABET.length)]).join('');
