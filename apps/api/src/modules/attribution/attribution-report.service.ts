import { BadRequestException, Injectable } from '@nestjs/common';
import type { AttributionReport, AttributionReportQuery, AttributionReportRow } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';

const DEFAULT_PERIOD_DAYS = 30;
const MS_PER_DAY = 86_400_000;
/** Longest period one report covers. */
const MAX_PERIOD_DAYS = 366;
const MAX_ROWS = 500;
const DIRECT = 'direct';
const MONEY_DECIMALS = 2;

type Row = { source: string | null; medium: string | null; campaign: string | null; orders: bigint; confirmed: bigint; delivered: bigint; returned: bigint; cancelled: bigint; delivered_revenue: Prisma.Decimal | null };

const dateOf = (value: string | undefined, field: string): Date | null => {
  if (value === undefined) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException({ message: 'Give a valid date', code: 'invalid_date', fields: { [field]: 'Invalid date' } });
  return date;
};

/**
 * Orders per last-touch source, medium and campaign for orders placed in a
 * period (task G1). One row per order is aggregated with FILTER, so an
 * order counts once in each column whatever happened to it afterwards:
 * delivered means it was delivered at least once (delivered_at), even if
 * returned later; returned and cancelled are its current status.
 */
@Injectable()
export class AttributionReportService {
  constructor(private readonly prisma: PrismaService) {}

  async report(query: AttributionReportQuery, now: Date = new Date()): Promise<AttributionReport> {
    const to = dateOf(query.to, 'to') ?? now;
    const from = dateOf(query.from, 'from') ?? new Date(to.getTime() - DEFAULT_PERIOD_DAYS * MS_PER_DAY);
    if (from > to) throw new BadRequestException({ message: 'The start must be before the end', code: 'invalid_period' });
    if (to.getTime() - from.getTime() > MAX_PERIOD_DAYS * MS_PER_DAY) throw new BadRequestException({ message: `At most ${MAX_PERIOD_DAYS} days`, code: 'period_too_long' });

    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT a.source, a.medium, a.campaign,
             COUNT(*)                                                          AS orders,
             COUNT(*) FILTER (WHERE o.confirmed_at IS NOT NULL)                AS confirmed,
             COUNT(*) FILTER (WHERE o.delivered_at IS NOT NULL)                AS delivered,
             COUNT(*) FILTER (WHERE o.status = 'returned')                     AS returned,
             COUNT(*) FILTER (WHERE o.status = 'cancelled')                    AS cancelled,
             SUM(o.total) FILTER (WHERE o.delivered_at IS NOT NULL)            AS delivered_revenue
        FROM orders o
        LEFT JOIN order_attributions a ON a.order_id = o.id
       WHERE o.created_at >= ${from} AND o.created_at < ${to}
       GROUP BY a.source, a.medium, a.campaign
       ORDER BY orders DESC, a.source NULLS LAST
       LIMIT ${MAX_ROWS}`);

    return { from: from.toISOString(), to: to.toISOString(), rows: rows.map((row) => this.toRow(row)) };
  }

  private toRow(row: Row): AttributionReportRow {
    return {
      source: row.source ?? DIRECT,
      medium: row.medium,
      campaign: row.campaign,
      orders: Number(row.orders),
      confirmed: Number(row.confirmed),
      delivered: Number(row.delivered),
      returned: Number(row.returned),
      cancelled: Number(row.cancelled),
      deliveredRevenue: (row.delivered_revenue ?? new Prisma.Decimal(0)).toFixed(MONEY_DECIMALS),
    };
  }
}
