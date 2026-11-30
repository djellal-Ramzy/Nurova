/**
 * Dashboard and reports (phase 5). Two views, never mixed in one figure
 * (spec §7): the cash view counts orders delivered in the period; the
 * cohort view follows orders placed in the period to their current state.
 * Money is a decimal string (DZD, 2 decimals); rates are 0..1 or null when
 * nothing decided them yet.
 */

/** Days, "today" and periods are calendar days in the store's time zone. */
export const STORE_TIME_ZONE = 'Africa/Algiers';
export const MAX_PERIOD_DAYS = 366;
export const DEFAULT_PERIOD_DAYS = 30;

/** Algiers calendar dates `YYYY-MM-DD`, both inclusive; the last 30 days when left out. */
export type AnalyticsPeriodQuery = { from?: string; to?: string };
export type ResolvedPeriod = { from: string; to: string; days: number };

export type Compared<T> = { current: T; previous: T };

/** Orders placed in the period, by where they stand now. */
export type PipelineCounts = {
  placed: number;
  awaitingConfirmation: number;
  confirmed: number;
  cancelledAtConfirmation: number;
  shipped: number;
  inTransit: number;
  delivered: number;
  refusedOrReturned: number;
};

export type DashboardOverview = {
  period: ResolvedPeriod;
  previousPeriod: ResolvedPeriod;
  cash: { deliveredMoney: Compared<string>; deliveredOrders: Compared<number>; averageDeliveredOrder: Compared<string | null> };
  /** Null unless the caller holds reports.financial. */
  profit: { estimated: Compared<string>; deliveredUnits: number; unitsWithoutCost: number } | null;
  pipeline: Compared<PipelineCounts>;
  rates: { confirmation: Compared<number | null>; delivery: Compared<number | null> };
  daily: { date: string; deliveredMoney: string; deliveredOrders: number }[];
  topProducts: { variantId: string | null; title: string; sku: string; deliveredUnits: number; deliveredMoney: string; returnRate: number | null }[];
  wilayas: { wilayaId: number; name: string; placed: number; finishedShipments: number; deliveryRate: number | null; belowAverage: boolean }[];
  campaigns: { source: string; campaign: string | null; orders: number; deliveryRate: number | null; deliveredMoney: string }[];
};

export const ATTENTION_KEYS = ['awaitingConfirmation', 'callbacksDue', 'heldForReview', 'unknownShipments', 'returnsToProcess', 'lowStock'] as const;
export type AttentionKey = (typeof ATTENTION_KEYS)[number];
/** Only the keys the caller may act on are present. */
export type AttentionCounts = Partial<Record<AttentionKey, number>>;

export const REPORT_KINDS = ['sales', 'products', 'wilayas', 'confirmation', 'carriers'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export type ReportQuery = AnalyticsPeriodQuery & { format?: 'json' | 'csv' };

/** One row per Algiers day of the period, days without orders included. */
export type SalesReportRow = { date: string; placed: number; confirmed: number; delivered: number; deliveredMoney: string; refusedOrReturned: number };
/** Margin only with reports.financial (null otherwise). */
export type ProductsReportRow = { variantId: string | null; title: string; sku: string; placedUnits: number; deliveredUnits: number; deliveredMoney: string; returnRate: number | null; margin: string | null };
export type WilayasReportRow = { wilayaId: number; name: string; placed: number; confirmationRate: number | null; deliveryRate: number | null; deliveredMoney: string; averageDeliveryDays: number | null };
/** staffId null: calls by a removed member or by the system. */
export type ConfirmationReportRow = { staffId: string | null; staffName: string | null; calls: number; confirmed: number; cancelled: number; noAnswer: number; confirmationRate: number | null; averageAttemptsPerConfirmed: number | null };
export type CarriersReportRow = { providerId: string; name: string; shipped: number; delivered: number; refusedOrReturned: number; deliveryRate: number | null; averageDeliveryDays: number | null };

export type ReportRowOf = {
  sales: SalesReportRow;
  products: ProductsReportRow;
  wilayas: WilayasReportRow;
  confirmation: ConfirmationReportRow;
  carriers: CarriersReportRow;
};
export type Report<Row> = { period: ResolvedPeriod; rows: Row[] };
