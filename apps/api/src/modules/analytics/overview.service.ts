import { Injectable } from '@nestjs/common';
import type { AnalyticsPeriodQuery, DashboardOverview, PermissionKey, PipelineCounts } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { resolvePeriod, type InstantRange } from './period.js';
import { datesOf, money, ORDER_IS, rate, storeDay, within } from './sql.js';

const TOP_PRODUCTS = 5;
const TOP_WILAYAS = 10;
const TOP_CAMPAIGNS = 5;
/** A wilaya this far under the store's delivery rate is flagged. */
const BELOW_AVERAGE_MARGIN = 0.1;
const DIRECT = 'direct';

export type OverviewViewer = { permissions: ReadonlySet<PermissionKey> };

type CashRow = { orders: number; money: Prisma.Decimal };
type PipelineRow = { placed: number; awaiting: number; confirmed: number; cancelled_at_confirmation: number; shipped: number; in_transit: number; delivered: number; refused: number };
type CostRow = { units: number; without_cost: number; goods: Prisma.Decimal };

/**
 * The dashboard (spec §8.1): cash view (delivered in the period), cohort
 * view (placed in the period), rates that leave undecided orders out,
 * estimated profit for reports.financial, and the lists below the band.
 * Live SQL, one query per figure, every query starting from an indexed date.
 */
@Injectable()
export class OverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async overview(query: AnalyticsPeriodQuery, viewer: OverviewViewer, now: Date = new Date()): Promise<DashboardOverview> {
    const { period, previous, range, previousRange } = resolvePeriod(query, now);
    const financial = viewer.permissions.has('reports.financial');
    const [cash, previousCash, pipeline, previousPipeline, daily, topProducts, wilayaRows, campaigns, profit, previousProfit, settings] = await Promise.all([
      this.cash(range),
      this.cash(previousRange),
      this.pipeline(range),
      this.pipeline(previousRange),
      this.daily(range, period.from, period.days),
      this.topProducts(range),
      this.wilayaRows(range),
      this.campaigns(range),
      financial ? this.profit(range) : null,
      financial ? this.profit(previousRange) : null,
      this.settings.get('reports'),
    ]);
    const deliveryRate = (counts: PipelineCounts) => rate(counts.delivered, counts.delivered + counts.refusedOrReturned);
    const storeRate = deliveryRate(pipeline);
    return {
      period,
      previousPeriod: previous,
      cash: {
        deliveredMoney: { current: money(cash.money), previous: money(previousCash.money) },
        deliveredOrders: { current: cash.orders, previous: previousCash.orders },
        averageDeliveredOrder: { current: average(cash), previous: average(previousCash) },
      },
      profit: profit && previousProfit ? { estimated: { current: profit.estimated, previous: previousProfit.estimated }, deliveredUnits: profit.deliveredUnits, unitsWithoutCost: profit.unitsWithoutCost } : null,
      pipeline: { current: pipeline, previous: previousPipeline },
      rates: {
        confirmation: { current: confirmationRate(pipeline), previous: confirmationRate(previousPipeline) },
        delivery: { current: storeRate, previous: deliveryRate(previousPipeline) },
      },
      daily,
      topProducts,
      wilayas: rankWilayas(wilayaRows, settings.minShipmentsForRate, storeRate),
      campaigns,
    };
  }

  private async cash(range: InstantRange): Promise<CashRow> {
    const [row] = await this.prisma.$queryRaw<CashRow[]>`
      SELECT COUNT(*)::int AS orders, COALESCE(SUM(o.total), 0) AS money
        FROM orders o WHERE ${within(Prisma.sql`o.delivered_at`, range)}`;
    return row ?? { orders: 0, money: new Prisma.Decimal(0) };
  }

  private async pipeline(range: InstantRange): Promise<PipelineCounts> {
    const [row] = await this.prisma.$queryRaw<PipelineRow[]>`
      SELECT COUNT(*)::int AS placed,
             COUNT(*) FILTER (WHERE o.status = 'awaiting_confirmation')::int AS awaiting,
             COUNT(*) FILTER (WHERE o.confirmed_at IS NOT NULL)::int AS confirmed,
             COUNT(*) FILTER (WHERE ${ORDER_IS.cancelledAtConfirmation})::int AS cancelled_at_confirmation,
             COUNT(*) FILTER (WHERE o.shipped_at IS NOT NULL)::int AS shipped,
             COUNT(*) FILTER (WHERE ${ORDER_IS.inTransit})::int AS in_transit,
             COUNT(*) FILTER (WHERE ${ORDER_IS.delivered})::int AS delivered,
             COUNT(*) FILTER (WHERE ${ORDER_IS.refusedOrReturned})::int AS refused
        FROM orders o WHERE ${within(Prisma.sql`o.created_at`, range)}`;
    return {
      placed: row?.placed ?? 0,
      awaitingConfirmation: row?.awaiting ?? 0,
      confirmed: row?.confirmed ?? 0,
      cancelledAtConfirmation: row?.cancelled_at_confirmation ?? 0,
      shipped: row?.shipped ?? 0,
      inTransit: row?.in_transit ?? 0,
      delivered: row?.delivered ?? 0,
      refusedOrReturned: row?.refused ?? 0,
    };
  }

  /** One entry per store day of the period, days without deliveries included. */
  private async daily(range: InstantRange, from: string, days: number): Promise<DashboardOverview['daily']> {
    const rows = await this.prisma.$queryRaw<{ day: string; orders: number; money: Prisma.Decimal }[]>`
      SELECT ${storeDay(Prisma.sql`o.delivered_at`)} AS day, COUNT(*)::int AS orders, SUM(o.total) AS money
        FROM orders o WHERE ${within(Prisma.sql`o.delivered_at`, range)}
       GROUP BY 1`;
    const byDay = new Map(rows.map((row) => [row.day, row]));
    return datesOf(from, days).map((date) => ({ date, deliveredMoney: money(byDay.get(date)?.money), deliveredOrders: byDay.get(date)?.orders ?? 0 }));
  }

  /** Lines of orders delivered in the period; a deleted variant keeps its snapshot name. */
  private async topProducts(range: InstantRange): Promise<DashboardOverview['topProducts']> {
    const rows = await this.prisma.$queryRaw<{ variant_id: string | null; title: string; sku: string; units: number; money: Prisma.Decimal; returned: number }[]>`
      SELECT i.variant_id, MIN(i.product_title) AS title, i.sku, SUM(i.quantity)::int AS units, SUM(i.line_total) AS money, SUM(i.returned_qty)::int AS returned
        FROM orders o JOIN order_items i ON i.order_id = o.id
       WHERE ${within(Prisma.sql`o.delivered_at`, range)}
       GROUP BY i.variant_id, i.sku
       ORDER BY units DESC, money DESC
       LIMIT ${TOP_PRODUCTS}`;
    return rows.map((row) => ({ variantId: row.variant_id, title: row.title, sku: row.sku, deliveredUnits: row.units, deliveredMoney: money(row.money), returnRate: rate(row.returned, row.units) }));
  }

  private async wilayaRows(range: InstantRange): Promise<WilayaRow[]> {
    return this.prisma.$queryRaw<WilayaRow[]>`
      SELECT o.wilaya_id AS wilaya_id, MIN(o.wilaya_name) AS name, COUNT(*)::int AS placed,
             COUNT(*) FILTER (WHERE ${ORDER_IS.delivered})::int AS delivered,
             COUNT(*) FILTER (WHERE ${ORDER_IS.refusedOrReturned})::int AS refused
        FROM orders o WHERE ${within(Prisma.sql`o.created_at`, range)}
       GROUP BY o.wilaya_id`;
  }

  /** Orders placed in the period by last-touch source and campaign; no campaign data → "direct". */
  private async campaigns(range: InstantRange): Promise<DashboardOverview['campaigns']> {
    const rows = await this.prisma.$queryRaw<{ source: string | null; campaign: string | null; orders: number; delivered: number; refused: number; money: Prisma.Decimal }[]>`
      SELECT a.source, a.campaign, COUNT(*)::int AS orders,
             COUNT(*) FILTER (WHERE ${ORDER_IS.delivered})::int AS delivered,
             COUNT(*) FILTER (WHERE ${ORDER_IS.refusedOrReturned})::int AS refused,
             COALESCE(SUM(o.total) FILTER (WHERE ${ORDER_IS.delivered}), 0) AS money
        FROM orders o LEFT JOIN order_attributions a ON a.order_id = o.id
       WHERE ${within(Prisma.sql`o.created_at`, range)}
       GROUP BY a.source, a.campaign
       ORDER BY money DESC, orders DESC
       LIMIT ${TOP_CAMPAIGNS}`;
    return rows.map((row) => ({ source: row.source ?? DIRECT, campaign: row.campaign, orders: row.orders, deliveryRate: rate(row.delivered, row.delivered + row.refused), deliveredMoney: money(row.money) }));
  }

  /**
   * Delivered money − goods (unit cost × quantity) − carrier cost of shipments
   * that ended in the period (delivered or back) − cost of returns received
   * in the period. Lines without a cost are counted so the figure can say it
   * is incomplete.
   */
  private async profit(range: InstantRange): Promise<{ estimated: string; deliveredUnits: number; unitsWithoutCost: number }> {
    const [[cash], [costs], [carriers], [returns]] = await Promise.all([
      this.prisma.$queryRaw<{ money: Prisma.Decimal }[]>`SELECT COALESCE(SUM(o.total), 0) AS money FROM orders o WHERE ${within(Prisma.sql`o.delivered_at`, range)}`,
      this.prisma.$queryRaw<CostRow[]>`
        SELECT COALESCE(SUM(i.quantity), 0)::int AS units,
               COALESCE(SUM(i.quantity) FILTER (WHERE i.unit_cost IS NULL), 0)::int AS without_cost,
               COALESCE(SUM(i.unit_cost * i.quantity), 0) AS goods
          FROM orders o JOIN order_items i ON i.order_id = o.id
         WHERE ${within(Prisma.sql`o.delivered_at`, range)}`,
      this.prisma.$queryRaw<{ cost: Prisma.Decimal }[]>`
        SELECT COALESCE(SUM(s.carrier_cost), 0) AS cost FROM shipments s
         WHERE (${within(Prisma.sql`s.delivered_at`, range)}) OR (${within(Prisma.sql`s.returned_at`, range)})`,
      this.prisma.$queryRaw<{ cost: Prisma.Decimal }[]>`SELECT COALESCE(SUM(r.return_cost), 0) AS cost FROM returns r WHERE ${within(Prisma.sql`r.received_at`, range)}`,
    ]);
    const estimated = new Prisma.Decimal(cash?.money ?? 0).minus(costs?.goods ?? 0).minus(carriers?.cost ?? 0).minus(returns?.cost ?? 0);
    return { estimated: money(estimated), deliveredUnits: costs?.units ?? 0, unitsWithoutCost: costs?.without_cost ?? 0 };
  }
}

type WilayaRow = { wilaya_id: number; name: string; placed: number; delivered: number; refused: number };

const average = (cash: CashRow): string | null => (cash.orders > 0 ? money(new Prisma.Decimal(cash.money).div(cash.orders)) : null);

const confirmationRate = (counts: PipelineCounts): number | null => rate(counts.confirmed, counts.confirmed + counts.cancelledAtConfirmation);

/** Rated wilayas worst first, then the ones without enough finished shipments by orders placed. */
const rankWilayas = (rows: readonly WilayaRow[], minShipments: number, storeRate: number | null): DashboardOverview['wilayas'] => {
  const wilayas = rows.map((row) => {
    const finishedShipments = row.delivered + row.refused;
    const deliveryRate = finishedShipments >= minShipments ? rate(row.delivered, finishedShipments) : null;
    const belowAverage = deliveryRate !== null && storeRate !== null && deliveryRate < storeRate - BELOW_AVERAGE_MARGIN;
    return { wilayaId: row.wilaya_id, name: row.name, placed: row.placed, finishedShipments, deliveryRate, belowAverage };
  });
  const rated = wilayas.filter((wilaya) => wilaya.deliveryRate !== null).toSorted((left, right) => (left.deliveryRate ?? 0) - (right.deliveryRate ?? 0));
  const unrated = wilayas.filter((wilaya) => wilaya.deliveryRate === null).toSorted((left, right) => right.placed - left.placed);
  return [...rated, ...unrated].slice(0, TOP_WILAYAS);
};
