import type { AnalyticsPeriodQuery, AttributionReportRow, ReportRowOf } from '@nuvora/contracts';
import type { reportsAdminEn } from '@/i18n/dictionaries/reports/en';

/** One tab per report (spec §8.3); "campaigns" is the attribution report. */
export const REPORT_TABS = ['sales', 'products', 'wilayas', 'campaigns', 'confirmation', 'carriers'] as const;
export type ReportTab = (typeof REPORT_TABS)[number];
export type TabRowOf = ReportRowOf & { campaigns: AttributionReportRow };
export type TabRow = TabRowOf[ReportTab];

const DEFAULT_TAB: ReportTab = 'sales';
const MS_PER_DAY = 86_400_000;
/** Africa/Algiers is UTC+1 all year (no daylight saving). */
const STORE_UTC_OFFSET = '+01:00';
const CHART_LIMIT = 10;

export type ColumnKey = keyof (typeof reportsAdminEn)['columns'];
export type ColumnFormat = 'day' | 'count' | 'money' | 'rate' | 'decimal' | 'text';

export type ColumnSpec<Row> = {
  id: ColumnKey;
  format: ColumnFormat;
  /** What the cell shows and sorts by: money as a number, a missing value as null. */
  value: (row: Row) => string | number | null;
  /** A second muted line under a text cell (the SKU under the product). */
  detail?: (row: Row) => string | null;
  /** Only for reports.financial. */
  financial?: boolean;
};

type ColumnsByTab = { [Tab in ReportTab]: readonly ColumnSpec<TabRowOf[Tab]>[] };

const COLUMNS: ColumnsByTab = {
  sales: [
    { id: 'date', format: 'day', value: (row) => row.date },
    { id: 'placed', format: 'count', value: (row) => row.placed },
    { id: 'confirmed', format: 'count', value: (row) => row.confirmed },
    { id: 'delivered', format: 'count', value: (row) => row.delivered },
    { id: 'deliveredMoney', format: 'money', value: (row) => Number(row.deliveredMoney) },
    { id: 'refusedOrReturned', format: 'count', value: (row) => row.refusedOrReturned },
  ],
  products: [
    { id: 'product', format: 'text', value: (row) => row.title, detail: (row) => row.sku },
    { id: 'placedUnits', format: 'count', value: (row) => row.placedUnits },
    { id: 'deliveredUnits', format: 'count', value: (row) => row.deliveredUnits },
    { id: 'deliveredMoney', format: 'money', value: (row) => Number(row.deliveredMoney) },
    { id: 'returnRate', format: 'rate', value: (row) => row.returnRate },
    { id: 'margin', format: 'money', value: (row) => (row.margin === null ? null : Number(row.margin)), financial: true },
  ],
  wilayas: [
    { id: 'wilaya', format: 'text', value: (row) => row.name },
    { id: 'placed', format: 'count', value: (row) => row.placed },
    { id: 'confirmationRate', format: 'rate', value: (row) => row.confirmationRate },
    { id: 'deliveryRate', format: 'rate', value: (row) => row.deliveryRate },
    { id: 'deliveredMoney', format: 'money', value: (row) => Number(row.deliveredMoney) },
    { id: 'averageDeliveryDays', format: 'decimal', value: (row) => row.averageDeliveryDays },
  ],
  campaigns: [
    { id: 'source', format: 'text', value: (row) => row.source },
    { id: 'medium', format: 'text', value: (row) => row.medium },
    { id: 'campaign', format: 'text', value: (row) => row.campaign },
    { id: 'orders', format: 'count', value: (row) => row.orders },
    { id: 'confirmed', format: 'count', value: (row) => row.confirmed },
    { id: 'delivered', format: 'count', value: (row) => row.delivered },
    { id: 'returned', format: 'count', value: (row) => row.returned },
    { id: 'deliveredMoney', format: 'money', value: (row) => Number(row.deliveredRevenue) },
  ],
  confirmation: [
    { id: 'staff', format: 'text', value: (row) => row.staffName },
    { id: 'calls', format: 'count', value: (row) => row.calls },
    { id: 'confirmed', format: 'count', value: (row) => row.confirmed },
    { id: 'cancelled', format: 'count', value: (row) => row.cancelled },
    { id: 'noAnswer', format: 'count', value: (row) => row.noAnswer },
    { id: 'confirmationRate', format: 'rate', value: (row) => row.confirmationRate },
    { id: 'averageAttempts', format: 'decimal', value: (row) => row.averageAttemptsPerConfirmed },
  ],
  carriers: [
    { id: 'carrier', format: 'text', value: (row) => row.name },
    { id: 'shipped', format: 'count', value: (row) => row.shipped },
    { id: 'delivered', format: 'count', value: (row) => row.delivered },
    { id: 'refusedOrReturned', format: 'count', value: (row) => row.refusedOrReturned },
    { id: 'deliveryRate', format: 'rate', value: (row) => row.deliveryRate },
    { id: 'averageDeliveryDays', format: 'decimal', value: (row) => row.averageDeliveryDays },
  ],
};

const isTab = (value: string | null): value is ReportTab => REPORT_TABS.includes(value as ReportTab);

/** `?tab=wilayas`; anything else is the sales tab. */
export const tabFromParams = (params: URLSearchParams): ReportTab => {
  const tab = params.get('tab');
  return isTab(tab) ? tab : DEFAULT_TAB;
};

/** The tab's columns; margin only for reports.financial (the API sends null otherwise). */
export const columnsFor = <Tab extends ReportTab>(tab: Tab, canSeeFinancial: boolean): readonly ColumnSpec<TabRowOf[Tab]>[] =>
  (COLUMNS[tab] as readonly ColumnSpec<TabRowOf[Tab]>[]).filter((column) => canSeeFinancial || !column.financial);

export const csvFilename = (tab: ReportTab, period: { from: string; to: string }): string => `report-${tab}-${period.from}-${period.to}.csv`;

const dayAfter = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + MS_PER_DAY).toISOString().slice(0, 'YYYY-MM-DD'.length);

/** The attribution report takes instants: the first Algiers day at 00:00 to the day after the last (exclusive). */
export const attributionRange = (period: { from: string; to: string }): { from: string; to: string } => ({
  from: `${period.from}T00:00:00${STORE_UTC_OFFSET}`,
  to: `${dayAfter(period.to)}T00:00:00${STORE_UTC_OFFSET}`,
});

export type ChartFormat = 'money' | 'rate';
export type ChartRow = { label: string | null; value: number };
type ChartSpec<Row> = { format: ChartFormat; label: (row: Row) => string | null; value: (row: Row) => number | null; ranked: boolean };

/** The one small chart above each table (spec §8.3). */
const CHARTS: { [Tab in ReportTab]: ChartSpec<TabRowOf[Tab]> } = {
  sales: { format: 'money', label: (row) => row.date, value: (row) => Number(row.deliveredMoney), ranked: false },
  products: { format: 'money', label: (row) => row.title, value: (row) => Number(row.deliveredMoney), ranked: true },
  wilayas: { format: 'rate', label: (row) => row.name, value: (row) => row.deliveryRate, ranked: true },
  campaigns: { format: 'money', label: (row) => row.source, value: (row) => Number(row.deliveredRevenue), ranked: true },
  confirmation: { format: 'rate', label: (row) => row.staffName, value: (row) => row.confirmationRate, ranked: true },
  carriers: { format: 'rate', label: (row) => row.name, value: (row) => row.deliveryRate, ranked: true },
};

export const chartFormatOf = (tab: ReportTab): ChartFormat => CHARTS[tab].format;

/**
 * Chart bars: days in order for sales; otherwise the top ten by value, rows
 * without a value left out. Campaigns are summed per source.
 */
export const chartRows = (tab: ReportTab, rows: readonly TabRow[]): ChartRow[] => {
  // Rows come from the same tab's request, so each tab's spec reads its own row type.
  const spec = CHARTS[tab] as ChartSpec<TabRow>;
  const points = rows.flatMap((row) => {
    const value = spec.value(row);
    return value === null ? [] : [{ label: spec.label(row), value }];
  });
  if (!spec.ranked) return points;
  const merged = tab === 'campaigns' ? sumByLabel(points) : points;
  return merged.toSorted((left, right) => right.value - left.value).slice(0, CHART_LIMIT);
};

const sumByLabel = (points: readonly ChartRow[]): ChartRow[] => {
  const totals = new Map<string | null, number>();
  points.forEach((point) => totals.set(point.label, (totals.get(point.label) ?? 0) + point.value));
  return [...totals].map(([label, value]) => ({ label, value }));
};

export type ReportPeriod = Required<AnalyticsPeriodQuery>;
