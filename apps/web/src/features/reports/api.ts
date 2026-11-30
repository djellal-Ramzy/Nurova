import { analyticsApi } from '@/features/analytics/api';
import { attributionRange, type ReportPeriod, type ReportTab, type TabRow } from './model';

/** One entry point per tab: the five analytics reports, and the attribution report for "campaigns". */
export const reportsApi = {
  rows: async (tab: ReportTab, period: ReportPeriod): Promise<TabRow[]> =>
    tab === 'campaigns' ? (await analyticsApi.attribution(attributionRange(period))).rows : (await analyticsApi.report(tab, period)).rows,
  csv: (tab: ReportTab, period: ReportPeriod): Promise<string> =>
    tab === 'campaigns' ? analyticsApi.attributionCsv(attributionRange(period)) : analyticsApi.reportCsv(tab, period),
};

export const reportsKeys = {
  rows: (tab: ReportTab, period: ReportPeriod) => ['analytics', 'report', tab, period] as const,
};
