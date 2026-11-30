import { Injectable } from '@nestjs/common';
import { CUSTOMER_PAGE_SIZE, type CustomerListItem, type CustomerListPage, type CustomerListQuery, type CustomerSegment, type RiskLevel } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { money } from '../analytics/sql.js';
import { SettingsService } from '../settings/settings.service.js';

const MIN_PHONE_DIGITS = 3;
const RETURNING_MIN_DELIVERED = 2;
const NEVER_DELIVERED_MIN_ORDERS = 2;
const ALGERIA_PREFIXES = ['00213', '213', '0'] as const;

// Every character that is not a digit. Matches " ", "+", "-" in "+213 555-12"; keeps "5".
// https://regex101.com/?flavor=javascript&flags=g&regex=%5CD&testString=%2B213%20555-12
const NON_DIGITS = /\D/g;
// A query made only of digits and phone punctuation. Accepts "0555 12 34", "+213-555"; rejects "Amina", "a1".
// https://regex101.com/?flavor=javascript&regex=%5E%5B%5Cd%5Cs%2B().-%5D%2B%24&testString=0555%2012%2034
const PHONE_LIKE = /^[\d\s+().-]+$/;

export type SegmentFacts = { orders: number; delivered: number; riskLevel: string; override: string | null; watchlisted: boolean };

/** The segments a customer belongs to (spec §8.4), in a fixed order. */
export const segmentsOf = (facts: SegmentFacts, vipMinDelivered: number): CustomerSegment[] => {
  const rules: [CustomerSegment, boolean][] = [
    ['new', facts.orders === 1],
    ['returning', facts.delivered >= RETURNING_MIN_DELIVERED],
    ['vip', facts.delivered >= vipMinDelivered],
    ['at_risk', facts.riskLevel === 'high' || facts.override === 'blocked' || facts.watchlisted],
    ['never_delivered', facts.orders >= NEVER_DELIVERED_MIN_ORDERS && facts.delivered === 0],
  ];
  return rules.filter(([, applies]) => applies).map(([segment]) => segment);
};

/** The national digits of a phone query ("0555 12" → "55512"), or null when it is not a phone. */
const nationalDigits = (query: string): string | null => {
  if (!PHONE_LIKE.test(query)) return null;
  const digits = query.replace(NON_DIGITS, '');
  const prefix = ALGERIA_PREFIXES.find((candidate) => digits.startsWith(candidate) && digits.length > candidate.length);
  const national = prefix ? digits.slice(prefix.length) : digits;
  return national.length >= MIN_PHONE_DIGITS ? national : null;
};

type ListRow = {
  id: string;
  full_name: string;
  phone_e164: string;
  wilaya_name: string | null;
  orders: number;
  delivered: number;
  refused: number;
  delivered_money: Prisma.Decimal;
  last_order_at: Date | null;
  risk_level: string | null;
  override: string | null;
  watchlisted: boolean;
  has_account: boolean;
  total: number;
};

/**
 * Every customer, guest or with an account (spec §8.4). Counts come from
 * the risk profile (zeros without one); the wilaya and date of the last
 * order from the orders; segments are computed from the same facts in
 * SQL (filter) and in segmentsOf (badges).
 */
@Injectable()
export class CustomersAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async list(query: CustomerListQuery, now: Date = new Date()): Promise<CustomerListPage> {
    const { vipMinDeliveredOrders } = await this.settings.get('customers');
    const page = Math.max(1, query.page ?? 1);
    const facts = this.factsSql(now);
    const conditions = [Prisma.sql`c.deleted_at IS NULL`, ...this.searchSql(query.q), ...this.segmentSql(query.segment, vipMinDeliveredOrders, now), ...(query.wilayaId ? [Prisma.sql`last.wilaya_id = ${query.wilayaId}`] : [])];
    const order = {
      last_order: Prisma.sql`last.created_at DESC NULLS LAST`,
      delivered_money: Prisma.sql`delivered_money DESC`,
      orders: Prisma.sql`orders DESC`,
    }[query.sort ?? 'last_order'];
    const rows = await this.prisma.$queryRaw<ListRow[]>`
      SELECT ${facts}, COUNT(*) OVER ()::int AS total
        FROM customers c
        LEFT JOIN customer_risk_profiles rp ON rp.customer_id = c.id
        LEFT JOIN LATERAL (SELECT o.wilaya_id, o.wilaya_name, o.created_at FROM orders o WHERE o.customer_id = c.id ORDER BY o.created_at DESC LIMIT 1) last ON TRUE
       WHERE ${Prisma.join(conditions, ' AND ')}
       ORDER BY ${order}, c.id
       LIMIT ${CUSTOMER_PAGE_SIZE} OFFSET ${(page - 1) * CUSTOMER_PAGE_SIZE}`;
    return { items: rows.map((row) => this.toItem(row, vipMinDeliveredOrders)), total: rows[0]?.total ?? 0, page, pageSize: CUSTOMER_PAGE_SIZE };
  }

  /** The columns every customer row carries (list and detail). */
  factsSql(now: Date): Prisma.Sql {
    return Prisma.sql`
      c.id, c.full_name, c.phone_e164, last.wilaya_name, last.created_at AS last_order_at,
      COALESCE(rp.total_orders, 0)::int AS orders, COALESCE(rp.delivered_orders, 0)::int AS delivered,
      COALESCE(rp.refused_orders, 0)::int AS refused, COALESCE(rp.delivered_amount, 0) AS delivered_money,
      rp.risk_level, rp.manual_override AS override,
      EXISTS (SELECT 1 FROM watchlist_entries w WHERE w.phone_e164 = c.phone_e164 AND w.lifted_at IS NULL AND w.expires_at > ${now}) AS watchlisted,
      EXISTS (SELECT 1 FROM orders a WHERE a.customer_id = c.id AND a.customer_account_id IS NOT NULL) AS has_account`;
  }

  toItem(row: Omit<ListRow, 'total'>, vipMinDelivered: number): CustomerListItem {
    const riskLevel = (row.risk_level ?? 'unknown') as RiskLevel | 'unknown';
    return {
      id: row.id,
      fullName: row.full_name,
      phone: row.phone_e164,
      wilayaName: row.wilaya_name,
      orders: row.orders,
      delivered: row.delivered,
      refused: row.refused,
      deliveredMoney: money(row.delivered_money),
      lastOrderAt: row.last_order_at?.toISOString() ?? null,
      riskLevel,
      hasAccount: row.has_account,
      segments: segmentsOf({ orders: row.orders, delivered: row.delivered, riskLevel, override: row.override, watchlisted: row.watchlisted }, vipMinDelivered),
    };
  }

  /** Name (case and accents ignored) or phone (any format, also its leading digits). */
  private searchSql(raw: string | undefined): Prisma.Sql[] {
    const query = raw?.trim();
    if (!query) return [];
    const exact = normalizeAlgerianPhone(query);
    if (exact) return [Prisma.sql`c.phone_e164 = ${exact}`];
    const national = nationalDigits(query);
    const byName = Prisma.sql`unaccent(lower(c.full_name)) LIKE '%' || unaccent(lower(${query})) || '%'`;
    return [national ? Prisma.sql`(${byName} OR c.phone_e164 LIKE ${`+213${national}%`})` : byName];
  }

  /** The SQL twin of segmentsOf. */
  private segmentSql(segment: CustomerSegment | undefined, vipMinDelivered: number, now: Date): Prisma.Sql[] {
    if (!segment) return [];
    const delivered = Prisma.sql`COALESCE(rp.delivered_orders, 0)`;
    const orders = Prisma.sql`COALESCE(rp.total_orders, 0)`;
    const filters: Readonly<Record<CustomerSegment, Prisma.Sql>> = {
      new: Prisma.sql`${orders} = 1`,
      returning: Prisma.sql`${delivered} >= ${RETURNING_MIN_DELIVERED}`,
      vip: Prisma.sql`${delivered} >= ${vipMinDelivered}`,
      at_risk: Prisma.sql`(rp.risk_level = 'high' OR rp.manual_override = 'blocked' OR EXISTS (SELECT 1 FROM watchlist_entries w WHERE w.phone_e164 = c.phone_e164 AND w.lifted_at IS NULL AND w.expires_at > ${now}))`,
      never_delivered: Prisma.sql`${orders} >= ${NEVER_DELIVERED_MIN_ORDERS} AND ${delivered} = 0`,
    };
    return [filters[segment]];
  }
}
