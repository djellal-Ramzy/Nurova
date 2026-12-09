import { Injectable } from '@nestjs/common';
import type { CouponStatus } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeCouponCode } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { couponWindowStatus, type BasketRule, type CampaignRule, type Localized } from './discount-rules.js';

export type BasketCandidate = { rule: BasketRule; couponId: string | null; code: string | null };
export type CodeLookup = { code: string; status: CouponStatus };
/** What the public campaign page shows. */
export type LiveCampaignPage = { slug: string; label: Localized; bannerUrl: string | null; startsAt: Date; endsAt: Date; showCountdown: boolean };
export type PhoneBlock = 'first_order_only' | 'already_used';

/** How long live campaigns are reused between prices (cart views come often; campaigns change rarely). */
export const CAMPAIGN_CACHE_MS = 30_000;
const CAMPAIGN_TARGETS = ['store', 'categories', 'products'] as const;
const FIRST_ORDER_SCOPE = 'first_order';
const CANCELLED = 'cancelled';
const APPLIED = 'applied';

const BASKET_SELECT = {
  id: true,
  name: true,
  titleAr: true,
  titleFr: true,
  titleEn: true,
  valueType: true,
  value: true,
  maxDiscountAmount: true,
  minSubtotal: true,
  customerScope: true,
  usageLimitPerCustomer: true,
  usageLimit: true,
  usageCount: true,
  priority: true,
  isActive: true,
  startsAt: true,
  endsAt: true,
  createdAt: true,
} satisfies Prisma.DiscountSelect;

type BasketRow = Prisma.DiscountGetPayload<{ select: typeof BASKET_SELECT }>;

const CAMPAIGN_SELECT = {
  id: true,
  slug: true,
  name: true,
  titleAr: true,
  titleFr: true,
  titleEn: true,
  valueType: true,
  value: true,
  appliesTo: true,
  endsAt: true,
  showCountdown: true,
  categories: { select: { categoryId: true } },
  products: { where: { role: 'target' }, select: { productId: true } },
} satisfies Prisma.DiscountSelect;

type CampaignRow = Prisma.DiscountGetPayload<{ select: typeof CAMPAIGN_SELECT }>;

const ZERO = new Prisma.Decimal(0);

const labelOf = (row: { name: string; titleAr: string | null; titleFr: string | null; titleEn: string | null }) => ({ ar: row.titleAr ?? row.name, fr: row.titleFr, en: row.titleEn });

export const toBasketRule = (row: BasketRow): BasketRule => ({
  id: row.id,
  label: labelOf(row),
  valueType: row.valueType as BasketRule['valueType'],
  value: row.value,
  maxDiscountAmount: row.maxDiscountAmount,
  minSubtotal: row.minSubtotal,
  firstOrderOnly: row.customerScope === FIRST_ORDER_SCOPE,
  usageLimitPerCustomer: row.usageLimitPerCustomer,
  priority: row.priority,
  createdAt: row.createdAt,
});

const toCampaignRule = (row: CampaignRow & { endsAt: Date }): CampaignRule => ({
  id: row.id,
  slug: row.slug,
  label: labelOf(row),
  valueType: row.valueType as CampaignRule['valueType'],
  value: row.value ?? ZERO,
  target: row.appliesTo as CampaignRule['target'],
  categoryIds: new Set(row.categories.map((category) => category.categoryId)),
  productIds: new Set(row.products.map((product) => product.productId)),
  endsAt: row.endsAt,
  showCountdown: row.showCountdown,
});

const hasEnd = (row: CampaignRow): row is CampaignRow & { endsAt: Date } => row.endsAt !== null;

/** Discounts live at `now`: active, not deleted, inside their dates (each optional). */
const liveAt = (now: Date): Prisma.DiscountWhereInput => ({
  isActive: true,
  deletedAt: null,
  AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
});

const windowOf = (row: BasketRow, coupon: { isActive: boolean; expiresAt: Date | null; usageCount: number; usageLimit: number | null } | null) => ({
  isActive: row.isActive && (coupon?.isActive ?? true),
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  expiresAt: coupon?.expiresAt ?? null,
  usageCount: row.usageCount,
  usageLimit: row.usageLimit,
  couponUsageCount: coupon?.usageCount ?? 0,
  couponUsageLimit: coupon?.usageLimit ?? null,
});

/** Reads the discounts that may price an order; the rules themselves live in discount-rules. */
@Injectable()
export class DiscountLookupService {
  private cached: { at: number; minute: number; rules: CampaignRule[] } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Live seasonal campaigns, reused for up to CAMPAIGN_CACHE_MS within the same minute. */
  async liveCampaigns(now: Date): Promise<CampaignRule[]> {
    const minute = Math.floor(now.getTime() / CAMPAIGN_CACHE_MS);
    // A cached rule is dropped the moment it ends, so no order is priced by an ended campaign.
    if (this.cached && this.cached.minute === minute && now.getTime() - this.cached.at < CAMPAIGN_CACHE_MS) return this.cached.rules.filter((rule) => rule.endsAt > now);
    const rows = await this.prisma.discount.findMany({
      where: { ...liveAt(now), method: 'automatic', appliesTo: { in: [...CAMPAIGN_TARGETS] }, endsAt: { gt: now } },
      select: CAMPAIGN_SELECT,
    });
    const rules = rows.filter(hasEnd).map(toCampaignRule);
    this.cached = { at: now.getTime(), minute, rules };
    return rules;
  }

  /** The live campaign behind `/offers/<slug>`, or null when unknown, not started, ended or stopped. */
  async liveCampaignPage(slug: string, now: Date): Promise<LiveCampaignPage | null> {
    return this.liveCampaignWhere({ slug }, now);
  }

  /** The same live campaign found by its id (a homepage spotlight points at it). */
  async liveCampaignById(id: string, now: Date): Promise<LiveCampaignPage | null> {
    return this.liveCampaignWhere({ id }, now);
  }

  private async liveCampaignWhere(match: Prisma.DiscountWhereInput, now: Date): Promise<LiveCampaignPage | null> {
    const row = await this.prisma.discount.findFirst({
      where: { ...liveAt(now), ...match, method: 'automatic', appliesTo: { in: [...CAMPAIGN_TARGETS] }, endsAt: { gt: now } },
      select: { slug: true, name: true, titleAr: true, titleFr: true, titleEn: true, bannerUrl: true, startsAt: true, endsAt: true, showCountdown: true, createdAt: true },
    });
    if (!row?.slug || !row.endsAt) return null;
    return { slug: row.slug, label: labelOf(row), bannerUrl: row.bannerUrl, startsAt: row.startsAt ?? row.createdAt, endsAt: row.endsAt, showCountdown: row.showCountdown };
  }

  /** Drops the campaign cache: after a campaign is saved, and in tests. */
  forget(): void {
    this.cached = null;
  }

  /**
   * Every automatic basket discount live now, plus the typed code's discount
   * when its window is open. `coupon` says what happened to the code.
   */
  async basketCandidates(code: string | null, now: Date): Promise<{ candidates: BasketCandidate[]; coupon: CodeLookup | null }> {
    const automatic = await this.prisma.discount.findMany({ where: { ...liveAt(now), method: 'automatic', appliesTo: 'order' }, select: BASKET_SELECT });
    const candidates = automatic
      .filter((row) => couponWindowStatus(windowOf(row, null), now) === 'ok')
      .map((row): BasketCandidate => ({ rule: toBasketRule(row), couponId: null, code: null }));
    if (code === null) return { candidates, coupon: null };
    const typed = await this.codeCandidate(normalizeCouponCode(code), now);
    return { candidates: typed.candidate ? [...candidates, typed.candidate] : candidates, coupon: typed.coupon };
  }

  /**
   * Why this phone may not use the rule, or null. Only rules with a phone
   * condition read the database. Order creation runs it again inside its
   * transaction, after locking the customer row, so two orders from one
   * phone are checked one after the other.
   */
  async phoneBlock(rule: BasketRule, phoneE164: string, client: Prisma.TransactionClient = this.prisma): Promise<PhoneBlock | null> {
    if (!rule.firstOrderOnly && rule.usageLimitPerCustomer === null) return null;
    const customer = await client.customer.findUnique({ where: { phoneE164 }, select: { id: true } });
    if (!customer) return null;
    if (rule.firstOrderOnly) {
      const earlier = await client.order.count({ where: { customerId: customer.id, status: { not: CANCELLED } } });
      if (earlier > 0) return 'first_order_only';
    }
    if (rule.usageLimitPerCustomer === null) return null;
    const uses = await client.couponRedemption.count({ where: { discountId: rule.id, customerId: customer.id, status: APPLIED } });
    return uses >= rule.usageLimitPerCustomer ? 'already_used' : null;
  }

  private async codeCandidate(code: string, now: Date): Promise<{ candidate: BasketCandidate | null; coupon: CodeLookup }> {
    const coupon = await this.prisma.coupon.findUnique({
      where: { code },
      select: { id: true, code: true, isActive: true, expiresAt: true, usageCount: true, usageLimit: true, discount: { select: { ...BASKET_SELECT, method: true, appliesTo: true, deletedAt: true } } },
    });
    const discount = coupon?.discount;
    if (!coupon || !discount || discount.deletedAt !== null || discount.method !== 'code' || discount.appliesTo !== 'order') {
      return { candidate: null, coupon: { code, status: 'unknown' } };
    }
    const status = couponWindowStatus(windowOf(discount, coupon), now);
    if (status !== 'ok') return { candidate: null, coupon: { code, status } };
    return { candidate: { rule: toBasketRule(discount), couponId: coupon.id, code: coupon.code }, coupon: { code, status: 'applied' } };
  }
}
