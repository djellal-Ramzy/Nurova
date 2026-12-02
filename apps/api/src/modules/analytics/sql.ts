import { STORE_TIME_ZONE } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import type { InstantRange } from './period.js';

/**
 * SQL building blocks shared by the dashboard and the reports, so every
 * figure uses the same definitions (spec §7). Timestamps are stored as UTC
 * without a time zone; a store day is read in STORE_TIME_ZONE.
 */

/** `column` (a UTC timestamp) as the store's calendar date, `YYYY-MM-DD`. */
export const storeDay = (column: Prisma.Sql): Prisma.Sql => Prisma.sql`to_char(((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${STORE_TIME_ZONE})::date, 'YYYY-MM-DD')`;

/** `column` inside the range (indexed date columns go first in every WHERE). */
export const within = (column: Prisma.Sql, range: InstantRange): Prisma.Sql => Prisma.sql`${column} >= ${range.from} AND ${column} < ${range.toExclusive}`;

/** Order states, as FILTER conditions on an `orders` row aliased `o`. */
export const ORDER_IS = {
  delivered: Prisma.sql`o.delivered_at IS NOT NULL`,
  /** Came back without ever being delivered (refused at the door, failed). */
  refusedOrReturned: Prisma.sql`o.delivered_at IS NULL AND o.status IN ('returning', 'returned')`,
  cancelledAtConfirmation: Prisma.sql`o.status = 'cancelled' AND o.confirmed_at IS NULL`,
  inTransit: Prisma.sql`o.shipped_at IS NOT NULL AND o.delivered_at IS NULL AND o.status NOT IN ('returning', 'returned', 'cancelled')`,
} as const;

const MONEY_DECIMALS = 2;

export const money = (value: Prisma.Decimal | string | number | null | undefined): string => new Prisma.Decimal(value ?? 0).toFixed(MONEY_DECIMALS);

/** A rate in [0, 1], or null when nothing decided it yet. */
export const rate = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

/** Every store date of a period, in order (`from` and `to` inclusive). */
export const datesOf = (from: string, days: number): string[] => {
  const start = Date.parse(`${from}T00:00:00Z`);
  const MS_PER_DAY = 86_400_000;
  return Array.from({ length: days }, (_, index) => new Date(start + index * MS_PER_DAY).toISOString().split('T')[0] ?? '');
};
