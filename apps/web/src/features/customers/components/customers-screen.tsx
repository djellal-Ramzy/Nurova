'use client';

import { CUSTOMER_SEGMENTS, CUSTOMER_SORTS, type CustomerListItem, type CustomerSegment } from '@nuvora/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserRoundCheckIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { formatMoney } from '@/features/analytics/format';
import { RISK_VARIANT } from '@/features/orders-admin/components/orders-screen';
import { FilterSelect } from '@/features/products/components/filter-select';
import { shippingApi, shippingKeys } from '@/features/shipping-settings/api';
import { localizePath, type Locale } from '@/i18n/config';
import { fill, formatDate, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { customersApi, customersKeys } from '../api';
import { CUSTOMER_PARAM, DEFAULT_CUSTOMER_LIST, listStateFromParams, paramsFromListState, queryOfList, sortSegments, type CustomerListState } from '../model';
import { CustomerDetailScreen } from './customer-detail-screen';

/** Spec: search waits for a pause in typing. */
const SEARCH_DEBOUNCE_MS = 300;
const WILAYAS_STALE_MS = 3_600_000;

const SEGMENT_VARIANT: Readonly<Record<CustomerSegment, 'default' | 'secondary' | 'destructive' | 'outline'>> = {
  vip: 'default',
  at_risk: 'destructive',
  never_delivered: 'outline',
  returning: 'secondary',
  new: 'outline',
};

export const customerHref = (locale: Locale, id: string): string => `${localizePath(locale, '/admin/customers')}?${CUSTOMER_PARAM}=${encodeURIComponent(id)}`;

/** `?customer=<id>` opens one customer; otherwise the list, whose filters live in the URL. */
export const CustomersRoute = (): ReactNode => {
  const id = useSearchParams().get(CUSTOMER_PARAM);
  return id ? <CustomerDetailScreen id={id} /> : <CustomersScreen />;
};

export const SegmentBadges = ({ segments }: { segments: readonly CustomerSegment[] }): ReactNode => {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap gap-1">
      {sortSegments(segments).map((segment) => (
        <Badge key={segment} variant={SEGMENT_VARIANT[segment]}>
          {t.admin.customers.segments[segment]}
        </Badge>
      ))}
    </span>
  );
};

const CustomersScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customers;
  const router = useRouter();
  const pathname = usePathname();
  const state = listStateFromParams(useSearchParams());
  const [draft, setDraft] = useState(state.q);
  const query = queryOfList(state);
  const customers = useQuery({ queryKey: customersKeys.list(query), queryFn: () => customersApi.list(query), placeholderData: keepPreviousData });
  const wilayas = useQuery({ queryKey: shippingKeys.wilayas, queryFn: shippingApi.wilayas, staleTime: WILAYAS_STALE_MS });

  const update = (patch: Partial<CustomerListState>): void => {
    const next = paramsFromListState({ ...state, page: 1, ...patch }).toString();
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  // Typing searches after a short pause; the URL stays the source of truth.
  useEffect(() => {
    if (draft === state.q) return undefined;
    const timer = setTimeout(() => update({ q: draft }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the draft starts a search
  }, [draft]);

  const items = customers.data?.items ?? [];
  const lastPage = customers.data ? Math.max(1, Math.ceil(customers.data.total / customers.data.pageSize)) : 1;
  const wilayaOptions = (wilayas.data ?? []).map((wilaya) => ({ value: String(wilaya.id), label: `${wilaya.code} · ${locale === 'ar' ? wilaya.nameAr : wilaya.nameFr}` }));

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex w-full max-w-sm flex-col gap-1 text-xs text-muted-foreground">
          {copy.search}
          <Input type="search" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={copy.searchPlaceholder} className="h-9" />
        </label>
        <FilterSelect id="customers-segment" label={copy.segment} anyLabel={copy.anySegment} value={state.segment} options={CUSTOMER_SEGMENTS.map((segment) => ({ value: segment, label: copy.segments[segment] }))} onChange={(segment) => update({ segment })} />
        <FilterSelect id="customers-wilaya" label={copy.wilaya} anyLabel={copy.anyWilaya} value={state.wilayaId === null ? '' : String(state.wilayaId)} options={wilayaOptions} onChange={(value) => update({ wilayaId: value ? Number(value) : null })} />
        <FilterSelect id="customers-sort" label={copy.sort} value={state.sort} options={CUSTOMER_SORTS.map((sort) => ({ value: sort, label: copy.sorts[sort] }))} onChange={(sort) => update({ sort: sort || DEFAULT_CUSTOMER_LIST.sort })} />
      </div>

      {customers.isPending ? <Skeleton className="h-96 w-full rounded-xl" /> : null}
      {customers.error ? <QueryError error={customers.error} onRetry={() => void customers.refetch()} /> : null}
      {customers.data && items.length === 0 ? <p className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">{copy.empty}</p> : null}
      {items.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow className="hover:bg-transparent">
                <TableHead>{copy.columns.customer}</TableHead>
                <TableHead className="hidden md:table-cell">{copy.columns.wilaya}</TableHead>
                <TableHead className="text-end">{copy.columns.orders}</TableHead>
                <TableHead className="hidden text-end sm:table-cell">{copy.columns.delivered}</TableHead>
                <TableHead className="hidden text-end sm:table-cell">{copy.columns.refused}</TableHead>
                <TableHead className="text-end">{copy.columns.money}</TableHead>
                <TableHead className="hidden lg:table-cell">{copy.columns.lastOrder}</TableHead>
                <TableHead>{copy.columns.risk}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <CustomerRow key={item.id} item={item} />
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {customers.data ? (
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular-nums">{fill(copy.total, { count: formatNumber(locale, customers.data.total) })}</span>
          {lastPage > 1 ? (
            <span className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })}>
                {copy.previous}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={state.page >= lastPage} onClick={() => update({ page: state.page + 1 })}>
                {copy.next}
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

const CustomerRow = ({ item }: { item: CustomerListItem }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customers;
  return (
    <TableRow>
      <TableCell className="py-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-1.5">
            <Link href={customerHref(locale, item.id)} className="font-medium underline-offset-4 hover:underline">
              {item.fullName}
            </Link>
            {item.hasAccount ? <UserRoundCheckIcon aria-label={copy.account} className="size-3.5 text-muted-foreground" /> : null}
          </span>
          <span dir="ltr" className="text-start text-xs text-muted-foreground tabular-nums">
            {item.phone}
          </span>
          <SegmentBadges segments={item.segments} />
        </div>
      </TableCell>
      <TableCell className="hidden md:table-cell">{item.wilayaName ?? '—'}</TableCell>
      <TableCell className="text-end tabular-nums">{formatNumber(locale, item.orders)}</TableCell>
      <TableCell className="hidden text-end tabular-nums sm:table-cell">{formatNumber(locale, item.delivered)}</TableCell>
      <TableCell className="hidden text-end tabular-nums sm:table-cell">{formatNumber(locale, item.refused)}</TableCell>
      <TableCell className="text-end whitespace-nowrap tabular-nums">{formatMoney(locale, item.deliveredMoney)}</TableCell>
      <TableCell className="hidden text-muted-foreground tabular-nums lg:table-cell">{item.lastOrderAt ? formatDate(locale, item.lastOrderAt) : '—'}</TableCell>
      <TableCell>{item.riskLevel === 'unknown' ? <Badge variant="outline">{copy.risk.unknown}</Badge> : <Badge variant={RISK_VARIANT[item.riskLevel]}>{copy.risk[item.riskLevel]}</Badge>}</TableCell>
    </TableRow>
  );
};
