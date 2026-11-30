import type { AnalyticsPeriodQuery, AttentionCounts, AttributionReport, DashboardOverview, Report, ReportKind, ReportRowOf } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** Client for apps/api/src/modules/analytics (dashboard, reports) and the attribution report. */
export const analyticsApi = {
  overview: (query: AnalyticsPeriodQuery): Promise<DashboardOverview> => authorizedRequest('/analytics/overview', { query }),
  attention: (): Promise<AttentionCounts> => authorizedRequest('/analytics/attention'),
  report: <K extends ReportKind>(kind: K, query: AnalyticsPeriodQuery): Promise<Report<ReportRowOf[K]>> => authorizedRequest(`/reports/${kind}`, { query }),
  /** The CSV text (the API answers text/csv). */
  reportCsv: (kind: ReportKind, query: AnalyticsPeriodQuery): Promise<string> => authorizedRequest(`/reports/${kind}`, { query: { ...query, format: 'csv' } }),
  /** The attribution report takes instants: the period's first day 00:00 to the day after its last, both in the store's time zone. */
  attribution: (query: { from: string; to: string }): Promise<AttributionReport> => authorizedRequest('/reports/attribution', { query }),
  attributionCsv: (query: { from: string; to: string }): Promise<string> => authorizedRequest('/reports/attribution', { query: { ...query, format: 'csv' } }),
};

export const analyticsKeys = {
  all: ['analytics'] as const,
  overview: (query: AnalyticsPeriodQuery) => ['analytics', 'overview', query] as const,
  attention: ['analytics', 'attention'] as const,
  report: (kind: string, query: AnalyticsPeriodQuery) => ['analytics', 'report', kind, query] as const,
};
