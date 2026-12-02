'use client';

import { useQuery } from '@tanstack/react-query';
import { DownloadIcon } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { NO_VALUE } from '@/features/analytics/format';
import { PeriodPicker } from '@/features/analytics/period-picker';
import { paramsFromPeriod, periodFromParams, queryOf, storeToday, type PeriodSelection } from '@/features/analytics/period';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { downloadCsv } from '@/features/orders-admin/model';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { reportsApi, reportsKeys } from '../api';
import { chartFormatOf, chartRows, columnsFor, csvFilename, REPORT_TABS, tabFromParams, type ColumnSpec, type ReportPeriod, type ReportTab, type TabRow } from '../model';
import { ReportChart } from './report-chart';
import { ReportTable } from './report-table';

const STALE_MS = 60_000;
const TAB_PARAM = 'tab';
/** The attribution report's source for orders with no campaign data. */
const DIRECT = 'direct';

/** Reports (spec §8.3): a period, a tab per report, a chart, a sortable table and CSV export. */
export const ReportsScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.reports;
  const user = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const today = storeToday();
  const tab = tabFromParams(new URLSearchParams(params.toString()));
  const selection = useMemo(() => periodFromParams(new URLSearchParams(params.toString())), [params]);
  const period = useMemo(() => queryOf(selection, today) as ReportPeriod, [selection, today]);
  const [exporting, setExporting] = useState(false);

  const report = useQuery({ queryKey: reportsKeys.rows(tab, period), queryFn: () => reportsApi.rows(tab, period), staleTime: STALE_MS });
  const columns = columnsFor(tab, hasPermission(user, 'reports.financial')) as readonly ColumnSpec<TabRow>[];
  const missingText = tab === 'campaigns' ? NO_VALUE : copy.unassigned;
  const textLabels = useMemo(() => ({ [DIRECT]: copy.direct }), [copy.direct]);

  const navigate = (next: { tab?: ReportTab; selection?: PeriodSelection }): void => {
    const search = paramsFromPeriod(next.selection ?? selection);
    const nextTab = next.tab ?? tab;
    if (nextTab !== REPORT_TABS[0]) search.set(TAB_PARAM, nextTab);
    const query = search.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const exportCsv = async (): Promise<void> => {
    setExporting(true);
    try {
      downloadCsv(await reportsApi.csv(tab, period), csvFilename(tab, period));
      toast.success(copy.exported);
    } catch {
      toast.error(copy.error);
    } finally {
      setExporting(false);
    }
  };

  const rows = report.data ?? [];
  const chart = chartRows(tab, rows).map((row) => (row.label === DIRECT ? { ...row, label: copy.direct } : row));

  return (
    <>
      <AdminPageHeader
        title={copy.title}
        lead={copy.lead}
        actions={
          <Button variant="outline" size="sm" onClick={() => void exportCsv()} disabled={exporting || rows.length === 0}>
            <DownloadIcon data-icon="inline-start" />
            {copy.export}
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <Tabs value={tab} onValueChange={(value) => navigate({ tab: value as ReportTab })}>
          <div className="-mx-1 overflow-x-auto px-1">
            <TabsList>
              {REPORT_TABS.map((key) => (
                <TabsTrigger key={key} value={key}>
                  {copy.tabs[key]}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <PeriodPicker value={selection} onChange={(next) => navigate({ selection: next })} today={today} />
      </div>

      {report.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border bg-card p-6 text-sm">
          <p>{copy.error}</p>
          <Button size="sm" variant="outline" onClick={() => void report.refetch()}>
            {t.admin.dashboard.retry}
          </Button>
        </div>
      ) : null}

      {report.isSuccess && rows.length === 0 ? <p className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">{copy.empty}</p> : null}

      {report.isSuccess && rows.length > 0 ? (
        <div className="flex flex-col gap-4">
          {chart.length > 0 ? (
            <ReportChart
              rows={chart}
              format={chartFormatOf(tab)}
              overTime={tab === 'sales'}
              missingLabel={missingText}
              summary={fill(copy.chartSummary, { label: copy.tabs[tab], count: formatNumber(locale, rows.length) })}
            />
          ) : null}
          <ReportTable columns={columns} rows={rows} isLoading={false} missingText={missingText} textLabels={textLabels} />
        </div>
      ) : null}

      {report.isPending ? <ReportTable columns={columns} rows={[]} isLoading missingText={missingText} /> : null}
    </>
  );
};
