/**
 * Ad attribution report (task G1): orders per last-touch source, medium and
 * campaign. Each order counts once in each column, whatever happened to it
 * afterwards (several shipments, events or a later return).
 */
export type AttributionReportRow = {
  /** "direct" when the order came with no campaign data. */
  source: string;
  medium: string | null;
  campaign: string | null;
  orders: number;
  confirmed: number;
  delivered: number;
  returned: number;
  cancelled: number;
  /** Total of the delivered orders, decimal string (DZD). */
  deliveredRevenue: string;
};

export type AttributionReport = { from: string; to: string; rows: AttributionReportRow[] };

export type AttributionReportQuery = { from?: string; to?: string };
