'use client';

import { DELIVERY_MODES, ORDER_LIST_SORTS, ORDER_LIST_TABS, RISK_LEVELS, type AdminOrderListItem, type OrderStatus, type RiskLevel } from '@nuvora/contracts';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { DownloadIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { FilterSelect } from '@/features/products/components/filter-select';
import { localizePath } from '@/i18n/config';
import { fill, formatDateTime, formatNumber, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ordersApi, ordersKeys } from '../api';
import { DEFAULT_LIST_STATE, downloadCsv, exportFiltersOf, isFiltered, ORDER_PARAM, paramsFromState, queryOf, stateFromParams, type OrderListState } from '../model';
import { OrderDetailScreen } from './order-detail-screen';

export const STATUS_VARIANT: Readonly<Record<OrderStatus, 'default' | 'secondary' | 'outline' | 'destructive'>> = {
  awaiting_confirmation: 'secondary',
  confirmed: 'default',
  preparing: 'default',
  ready_to_ship: 'default',
  shipped: 'outline',
  out_for_delivery: 'outline',
  delivered: 'outline',
  failed_delivery: 'destructive',
  returning: 'destructive',
  returned: 'outline',
  cancelled: 'outline',
};

export const RISK_VARIANT: Readonly<Record<RiskLevel, 'secondary' | 'outline' | 'destructive'>> = { low: 'outline', medium: 'secondary', high: 'destructive' };

export const orderHref = (locale: Parameters<typeof localizePath>[0], id: string): string => `${localizePath(locale, '/admin/orders')}?${ORDER_PARAM}=${encodeURIComponent(id)}`;

/** `?order=<id>` opens one order; otherwise the list, whose filters live in the URL. */
export const OrdersRoute = (): ReactNode => {
  const id = useSearchParams().get(ORDER_PARAM);
  return id ? <OrderDetailScreen id={id} /> : <OrdersScreen />;
};

export const OrdersScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.orders;
  const router = useRouter();
  const pathname = usePathname();
  const state = stateFromParams(useSearchParams());
  const [draft, setDraft] = useState(state.q);
  const canExport = hasPermission(useCurrentUser(), 'orders.export');
  const query = queryOf(state);
  const orders = useQuery({ queryKey: ordersKeys.list(query), queryFn: () => ordersApi.list(query), placeholderData: keepPreviousData });

  /** Filters write the URL (shareable, survives reload and back); paging resets unless asked. */
  const update = (patch: Partial<OrderListState>): void => {
    const next = paramsFromState({ ...state, page: 1, ...patch }).toString();
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  const exportCsv = useMutation({
    mutationFn: () => ordersApi.export(exportFiltersOf(state)),
    onSuccess: (csv) => {
      downloadCsv(csv, `orders-${new Date().toISOString().slice(0, 'YYYY-MM-DD'.length)}.csv`);
      toast.success(copy.exported);
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const search = (event: FormEvent): void => {
    event.preventDefault();
    update({ q: draft });
  };

  const items = orders.data?.items ?? [];
  const lastPage = orders.data ? Math.max(1, Math.ceil(orders.data.total / orders.data.pageSize)) : 1;
  const filtered = isFiltered(state);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={copy.title}
        lead={copy.lead}
        actions={
          canExport ? (
            <Button variant="outline" disabled={exportCsv.isPending} onClick={() => exportCsv.mutate()}>
              <DownloadIcon data-icon="inline-start" />
              {copy.export}
            </Button>
          ) : null
        }
      />

      <Tabs value={state.tab} onValueChange={(tab) => update({ tab: tab as OrderListState['tab'] })}>
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList>
            {ORDER_LIST_TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {copy.tabs[tab]}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>

      <div className="flex flex-col gap-3">
        <form onSubmit={search} role="search" className="flex max-w-xl gap-2">
          <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={copy.search} aria-label={copy.search} />
          <Button type="submit" variant="outline">{copy.searchAction}</Button>
        </form>
        <div className="flex flex-wrap items-end gap-3">
          <FilterSelect id="orders-risk" label={copy.filters.risk} anyLabel={copy.filters.anyRisk} value={state.riskLevel} options={RISK_LEVELS.map((level) => ({ value: level, label: copy.riskLevels[level] }))} onChange={(riskLevel) => update({ riskLevel })} />
          <FilterSelect id="orders-mode" label={copy.filters.mode} anyLabel={copy.filters.anyMode} value={state.deliveryMode} options={DELIVERY_MODES.map((mode) => ({ value: mode, label: copy.deliveryModes[mode] }))} onChange={(deliveryMode) => update({ deliveryMode })} />
          <FilterSelect id="orders-sort" label={copy.filters.sort} value={state.sort} options={ORDER_LIST_SORTS.map((sort) => ({ value: sort, label: copy.sorts[sort] }))} onChange={(sort) => update({ sort: sort || 'newest' })} />
          <label className="flex w-40 flex-col gap-1 text-xs text-muted-foreground">
            {copy.filters.from}
            <Input type="date" dir="ltr" className="h-9" value={state.from} onChange={(event) => update({ from: event.target.value })} />
          </label>
          <label className="flex w-40 flex-col gap-1 text-xs text-muted-foreground">
            {copy.filters.to}
            <Input type="date" dir="ltr" className="h-9" value={state.to} onChange={(event) => update({ to: event.target.value })} />
          </label>
          {filtered ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft('');
                update({ ...DEFAULT_LIST_STATE, tab: state.tab });
              }}
            >
              {copy.filters.reset}
            </Button>
          ) : null}
        </div>
      </div>

      {orders.isPending ? <Skeleton className="h-96 w-full rounded-xl" /> : null}
      {orders.error ? <QueryError error={orders.error} onRetry={() => void orders.refetch()} /> : null}
      {orders.data && items.length === 0 ? <p className="text-sm text-muted-foreground">{filtered || state.tab !== 'all' ? copy.empty : copy.emptyAll}</p> : null}
      {items.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.columns.order}</TableHead>
              <TableHead>{copy.columns.date}</TableHead>
              <TableHead>{copy.columns.customer}</TableHead>
              <TableHead>{copy.columns.destination}</TableHead>
              <TableHead>{copy.columns.status}</TableHead>
              <TableHead>{copy.columns.risk}</TableHead>
              <TableHead className="text-end">{copy.columns.total}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <OrderRow key={item.id} item={item} />
            ))}
          </TableBody>
        </Table>
      ) : null}

      {orders.data ? (
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular-nums">{fill(copy.total, { count: formatNumber(locale, orders.data.total) })}</span>
          {lastPage > 1 ? (
            <span className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })}>{copy.previous}</Button>
              <Button type="button" variant="outline" size="sm" disabled={state.page >= lastPage} onClick={() => update({ page: state.page + 1 })}>{copy.next}</Button>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

const OrderRow = ({ item }: { item: AdminOrderListItem }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.orders;
  return (
    <TableRow>
      <TableCell>
        <Link href={orderHref(locale, item.id)} className="font-medium tabular-nums underline-offset-4 hover:underline" dir="ltr">
          {item.orderNumber}
        </Link>
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(locale, item.createdAt)}</TableCell>
      <TableCell>
        <div dir="auto">{item.customerName}</div>
        <div className="text-xs tabular-nums text-muted-foreground" dir="ltr">
          {item.phone}
        </div>
      </TableCell>
      <TableCell>
        <div>{item.wilayaName}</div>
        <div className="text-xs text-muted-foreground">{[item.communeName, copy.deliveryModes[item.deliveryMode]].filter(Boolean).join(' · ')}</div>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          <Badge variant={STATUS_VARIANT[item.status]}>{copy.statuses[item.status]}</Badge>
          {item.status === 'awaiting_confirmation' && item.confirmationStatus !== 'awaiting' ? <Badge variant={item.held ? 'destructive' : 'outline'}>{copy.confirmationStatuses[item.confirmationStatus]}</Badge> : null}
        </div>
      </TableCell>
      <TableCell>{item.riskLevel ? <Badge variant={RISK_VARIANT[item.riskLevel]}>{copy.riskLevels[item.riskLevel]}</Badge> : '—'}</TableCell>
      <TableCell className="text-end tabular-nums">{formatPrice(locale, Number(item.total))}</TableCell>
    </TableRow>
  );
};
