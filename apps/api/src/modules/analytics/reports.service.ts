import { Injectable } from '@nestjs/common';
import type { AnalyticsPeriodQuery, PermissionKey, Report, ReportKind, ReportRowOf } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import type { CsvValue } from './csv.js';
import { resolvePeriod, type InstantRange } from './period.js';
import { datesOf, money, ORDER_IS, rate, storeDay, within } from './sql.js';

const SECONDS_PER_DAY = 86_400;
const DAYS_DECIMALS = 10;
const ATTEMPT_DECIMALS = 100;
const CONFIRMED_OUTCOMES = Prisma.sql`('confirmed', 'confirmed_modified')`;

export type ReportViewer = { permissions: ReadonlySet<PermissionKey> };

/** A report's CSV columns and how one row becomes a CSV line (spec §8.3). */
export const CSV_SHAPE: { readonly [K in ReportKind]: { columns: readonly string[]; line: (row: ReportRowOf[K]) => CsvValue[] } } = {
  sales: { columns: ['date', 'placed', 'confirmed', 'delivered', 'delivered_money', 'refused_or_returned'], line: (r) => [r.date, r.placed, r.confirmed, r.delivered, r.deliveredMoney, r.refusedOrReturned] },
  products: {
    columns: ['sku', 'title', 'placed_units', 'delivered_units', 'delivered_money', 'return_rate', 'margin'],
    line: (r) => [r.sku, r.title, r.placedUnits, r.deliveredUnits, r.deliveredMoney, r.returnRate, r.margin],
  },
  wilayas: {
    columns: ['wilaya', 'placed', 'confirmation_rate', 'delivery_rate', 'delivered_money', 'average_delivery_days'],
    line: (r) => [r.name, r.placed, r.confirmationRate, r.deliveryRate, r.deliveredMoney, r.averageDeliveryDays],
  },
  confirmation: {
    columns: ['staff', 'calls', 'confirmed', 'cancelled', 'no_answer', 'confirmation_rate', 'average_attempts_per_confirmed'],
    line: (r) => [r.staffName, r.calls, r.confirmed, r.cancelled, r.noAnswer, r.confirmationRate, r.averageAttemptsPerConfirmed],
  },
  carriers: {
    columns: ['carrier', 'shipped', 'delivered', 'refused_or_returned', 'delivery_rate', 'average_delivery_days'],
    line: (r) => [r.name, r.shipped, r.delivered, r.refusedOrReturned, r.deliveryRate, r.averageDeliveryDays],
  },
};

const days = (seconds: number | string | null): number | null => (seconds === null ? null : Math.round((Number(seconds) / SECONDS_PER_DAY) * DAYS_DECIMALS) / DAYS_DECIMALS);
const rounded = (value: number | string | null): number | null => (value === null ? null : Math.round(Number(value) * ATTEMPT_DECIMALS) / ATTEMPT_DECIMALS);

/**
 * The reports (spec §8.3), with the dashboard's definitions. Each event is
 * counted on the day it happened (placed, confirmed, delivered, back at the
 * store); rates follow orders placed in the period.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async report<K extends ReportKind>(kind: K, query: AnalyticsPeriodQuery, viewer: ReportViewer, now: Date = new Date()): Promise<Report<ReportRowOf[K]>> {
    const { period, range } = resolvePeriod(query, now);
    const builders: { readonly [Kind in ReportKind]: () => Promise<ReportRowOf[Kind][]> } = {
      sales: () => this.sales(range, period.from, period.days),
      products: () => this.products(range, viewer.permissions.has('reports.financial')),
      wilayas: () => this.wilayas(range),
      confirmation: () => this.confirmation(range),
      carriers: () => this.carriers(range),
    };
    return { period, rows: (await builders[kind]()) as ReportRowOf[K][] };
  }

  private async sales(range: InstantRange, from: string, periodDays: number): Promise<ReportRowOf['sales'][]> {
    const perDay = (column: Prisma.Sql, extra: Prisma.Sql = Prisma.sql`TRUE`) =>
      this.prisma.$queryRaw<{ day: string; count: number; money: Prisma.Decimal | null }[]>`
        SELECT ${storeDay(column)} AS day, COUNT(*)::int AS count, SUM(o.total) AS money
          FROM orders o WHERE ${within(column, range)} AND ${extra} GROUP BY 1`;
    const [placed, confirmed, delivered, back] = await Promise.all([
      perDay(Prisma.sql`o.created_at`),
      perDay(Prisma.sql`o.confirmed_at`),
      perDay(Prisma.sql`o.delivered_at`),
      // Back at the store without ever being delivered, on the day it came back.
      perDay(Prisma.sql`o.returned_at`, Prisma.sql`o.delivered_at IS NULL`),
    ]);
    const index = (rows: { day: string; count: number; money: Prisma.Decimal | null }[]) => new Map(rows.map((row) => [row.day, row]));
    const [p, c, d, b] = [index(placed), index(confirmed), index(delivered), index(back)];
    return datesOf(from, periodDays).map((date) => ({
      date,
      placed: p.get(date)?.count ?? 0,
      confirmed: c.get(date)?.count ?? 0,
      delivered: d.get(date)?.count ?? 0,
      deliveredMoney: money(d.get(date)?.money),
      refusedOrReturned: b.get(date)?.count ?? 0,
    }));
  }

  /** Units placed (orders placed in the period) and delivered (orders delivered in it); a deleted variant keeps its line's name. */
  private async products(range: InstantRange, financial: boolean): Promise<ReportRowOf['products'][]> {
    const placedHere = within(Prisma.sql`o.created_at`, range);
    const deliveredHere = within(Prisma.sql`o.delivered_at`, range);
    const rows = await this.prisma.$queryRaw<{ variant_id: string | null; title: string; sku: string; placed_units: number; delivered_units: number; money: Prisma.Decimal; returned: number; margin: Prisma.Decimal | null }[]>`
      SELECT i.variant_id, MIN(i.product_title) AS title, i.sku,
             COALESCE(SUM(i.quantity) FILTER (WHERE ${placedHere}), 0)::int AS placed_units,
             COALESCE(SUM(i.quantity) FILTER (WHERE ${deliveredHere}), 0)::int AS delivered_units,
             COALESCE(SUM(i.line_total) FILTER (WHERE ${deliveredHere}), 0) AS money,
             COALESCE(SUM(i.returned_qty) FILTER (WHERE ${deliveredHere}), 0)::int AS returned,
             SUM(i.line_total - i.unit_cost * i.quantity) FILTER (WHERE ${deliveredHere} AND i.unit_cost IS NOT NULL) AS margin
        FROM orders o JOIN order_items i ON i.order_id = o.id
       WHERE (${placedHere}) OR (${deliveredHere})
       GROUP BY i.variant_id, i.sku
       ORDER BY money DESC, placed_units DESC`;
    return rows.map((row) => ({
      variantId: row.variant_id,
      title: row.title,
      sku: row.sku,
      placedUnits: row.placed_units,
      deliveredUnits: row.delivered_units,
      deliveredMoney: money(row.money),
      returnRate: rate(row.returned, row.delivered_units),
      margin: financial && row.margin !== null ? money(row.margin) : null,
    }));
  }

  /** Rates on orders placed in the period; money and delivery time on orders delivered in it. */
  private async wilayas(range: InstantRange): Promise<ReportRowOf['wilayas'][]> {
    const [cohort, cash] = await Promise.all([
      this.prisma.$queryRaw<{ wilaya_id: number; name: string; placed: number; confirmed: number; cancelled: number; delivered: number; refused: number }[]>`
        SELECT o.wilaya_id, MIN(o.wilaya_name) AS name, COUNT(*)::int AS placed,
               COUNT(*) FILTER (WHERE o.confirmed_at IS NOT NULL)::int AS confirmed,
               COUNT(*) FILTER (WHERE ${ORDER_IS.cancelledAtConfirmation})::int AS cancelled,
               COUNT(*) FILTER (WHERE ${ORDER_IS.delivered})::int AS delivered,
               COUNT(*) FILTER (WHERE ${ORDER_IS.refusedOrReturned})::int AS refused
          FROM orders o WHERE ${within(Prisma.sql`o.created_at`, range)} GROUP BY o.wilaya_id`,
      this.prisma.$queryRaw<{ wilaya_id: number; name: string; money: Prisma.Decimal; seconds: number | null }[]>`
        SELECT o.wilaya_id, MIN(o.wilaya_name) AS name, SUM(o.total) AS money,
               AVG(EXTRACT(EPOCH FROM (o.delivered_at - o.shipped_at))) FILTER (WHERE o.shipped_at IS NOT NULL) AS seconds
          FROM orders o WHERE ${within(Prisma.sql`o.delivered_at`, range)} GROUP BY o.wilaya_id`,
    ]);
    const cashOf = new Map(cash.map((row) => [row.wilaya_id, row]));
    const ids = [...new Set([...cohort.map((row) => row.wilaya_id), ...cash.map((row) => row.wilaya_id)])];
    const cohortOf = new Map(cohort.map((row) => [row.wilaya_id, row]));
    return ids
      .map((id) => {
        const placed = cohortOf.get(id);
        const delivered = cashOf.get(id);
        return {
          wilayaId: id,
          name: placed?.name ?? delivered?.name ?? '',
          placed: placed?.placed ?? 0,
          confirmationRate: placed ? rate(placed.confirmed, placed.confirmed + placed.cancelled) : null,
          deliveryRate: placed ? rate(placed.delivered, placed.delivered + placed.refused) : null,
          deliveredMoney: money(delivered?.money),
          averageDeliveryDays: days(delivered?.seconds ?? null),
        };
      })
      .toSorted((left, right) => right.placed - left.placed);
  }

  /** Calls made in the period, per staff member; calls without one (removed member, system) share one row. */
  private async confirmation(range: InstantRange): Promise<ReportRowOf['confirmation'][]> {
    const rows = await this.prisma.$queryRaw<{ agent_id: string | null; name: string | null; calls: number; confirmed: number; cancelled: number; no_answer: number; attempts: Prisma.Decimal | null }[]>`
      SELECT v.agent_id, MIN(u.full_name) AS name, COUNT(*)::int AS calls,
             COUNT(*) FILTER (WHERE v.outcome IN ${CONFIRMED_OUTCOMES})::int AS confirmed,
             COUNT(*) FILTER (WHERE v.outcome = 'cancelled')::int AS cancelled,
             COUNT(*) FILTER (WHERE v.outcome = 'no_answer')::int AS no_answer,
             AVG(v.attempt_no) FILTER (WHERE v.outcome IN ${CONFIRMED_OUTCOMES}) AS attempts
        FROM verification_attempts v LEFT JOIN users u ON u.id = v.agent_id
       WHERE v.channel = 'call' AND ${within(Prisma.sql`v.created_at`, range)}
       GROUP BY v.agent_id
       ORDER BY calls DESC`;
    return rows.map((row) => ({
      staffId: row.agent_id,
      staffName: row.agent_id ? row.name : null,
      calls: row.calls,
      confirmed: row.confirmed,
      cancelled: row.cancelled,
      noAnswer: row.no_answer,
      confirmationRate: rate(row.confirmed, row.confirmed + row.cancelled),
      averageAttemptsPerConfirmed: rounded(row.attempts === null ? null : row.attempts.toString()),
    }));
  }

  /** Shipments handed over to each carrier in the period, followed to their end. */
  private async carriers(range: InstantRange): Promise<ReportRowOf['carriers'][]> {
    const rows = await this.prisma.$queryRaw<{ provider_id: string; name: string; shipped: number; delivered: number; refused: number; seconds: number | null }[]>`
      SELECT s.provider_id, MIN(p.name) AS name, COUNT(*)::int AS shipped,
             COUNT(*) FILTER (WHERE s.delivered_at IS NOT NULL)::int AS delivered,
             COUNT(*) FILTER (WHERE s.delivered_at IS NULL AND s.status IN ('returning', 'returned_to_sender'))::int AS refused,
             AVG(EXTRACT(EPOCH FROM (s.delivered_at - s.picked_up_at))) FILTER (WHERE s.delivered_at IS NOT NULL) AS seconds
        FROM shipments s JOIN delivery_providers p ON p.id = s.provider_id
       WHERE ${within(Prisma.sql`s.picked_up_at`, range)}
       GROUP BY s.provider_id
       ORDER BY shipped DESC`;
    return rows.map((row) => ({
      providerId: row.provider_id,
      name: row.name,
      shipped: row.shipped,
      delivered: row.delivered,
      refusedOrReturned: row.refused,
      deliveryRate: rate(row.delivered, row.delivered + row.refused),
      averageDeliveryDays: days(row.seconds),
    }));
  }
}
