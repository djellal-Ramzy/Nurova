'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';
import { analyticsApi, analyticsKeys } from '@/features/analytics/api';
import { paramsFromPeriod, periodFromParams, queryOf, storeToday, type PeriodSelection } from '@/features/analytics/period';
import { CashBand, CashBandError, CashBandSkeleton } from './cash-band';

/** Spec §10: dashboard data stays fresh for a minute. */
const STALE_MS = 60_000;

/** The dashboard for staff with reports.read; the period lives in the URL. */
export const DashboardScreen = (): ReactNode => {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const today = storeToday();
  const selection = useMemo(() => periodFromParams(new URLSearchParams(params.toString())), [params]);
  const query = useMemo(() => queryOf(selection, today), [selection, today]);

  const overview = useQuery({
    queryKey: analyticsKeys.overview(query),
    queryFn: () => analyticsApi.overview(query),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });

  const select = (next: PeriodSelection): void => {
    const search = paramsFromPeriod(next).toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };

  if (overview.data) return <CashBand overview={overview.data} selection={selection} onSelect={select} today={today} />;
  if (overview.isError) return <CashBandError onRetry={() => void overview.refetch()} selection={selection} onSelect={select} today={today} />;
  return <CashBandSkeleton />;
};
