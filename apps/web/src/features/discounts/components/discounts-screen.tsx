'use client';

import { DISCOUNT_STATUSES, type DiscountListItem } from '@nuvora/contracts';
import { DISCOUNT_METHODS } from '@nuvora/validation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { formatMoney } from '@/features/analytics/format';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { FilterSelect } from '@/features/products/components/filter-select';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { discountsApi, discountsKeys } from '../api';
import { STATUS_TONE } from '../discount-form';
import { DEFAULT_DISCOUNT_LIST, listStateFromParams, paramsFromListState, queryOfList, type DiscountListState } from '../query';
import { DiscountSheet, type SheetTarget } from './discount-sheet';
import { periodLabel, usesLabel, valueLabel } from './shared';

/** Search waits for a pause in typing. */
const SEARCH_DEBOUNCE_MS = 300;

/** Discounts and codes (spec §7). Looking needs discounts.read; changing, discounts.write. */
export const DiscountsScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.discounts;
  const canWrite = hasPermission(useCurrentUser(), 'discounts.write');
  const router = useRouter();
  const pathname = usePathname();
  const state = listStateFromParams(useSearchParams());
  const [draft, setDraft] = useState(state.q);
  const [target, setTarget] = useState<SheetTarget | null>(null);
  const query = queryOfList(state);
  const discounts = useQuery({ queryKey: discountsKeys.list(query), queryFn: () => discountsApi.list(query), placeholderData: keepPreviousData });

  const update = (patch: Partial<DiscountListState>): void => {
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

  const items = (discounts.data?.items ?? []).filter((item): item is DiscountListItem => item.kind === 'basket');
  const lastPage = discounts.data ? Math.max(1, Math.ceil(discounts.data.total / discounts.data.pageSize)) : 1;
  const filtered = state.q !== DEFAULT_DISCOUNT_LIST.q || state.status !== '' || state.method !== '';

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={copy.title}
        lead={copy.lead}
        actions={
          canWrite ? (
            <Button type="button" onClick={() => setTarget({ mode: 'create' })}>
              <PlusIcon data-icon="inline-start" />
              {copy.newDiscount}
            </Button>
          ) : undefined
        }
      />
      {canWrite ? null : <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">{copy.readOnly}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex w-full max-w-sm flex-col gap-1 text-xs text-muted-foreground">
          {copy.search}
          <Input type="search" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={copy.searchPlaceholder} className="h-9" />
        </label>
        <FilterSelect id="discounts-status" label={copy.status} anyLabel={copy.anyStatus} value={state.status} options={DISCOUNT_STATUSES.map((status) => ({ value: status, label: copy.statuses[status] }))} onChange={(status) => update({ status })} />
        <FilterSelect id="discounts-method" label={copy.method} anyLabel={copy.anyMethod} value={state.method} options={DISCOUNT_METHODS.map((method) => ({ value: method, label: copy.methods[method] }))} onChange={(method) => update({ method })} />
      </div>

      {discounts.isPending ? <Skeleton className="h-96 w-full rounded-xl" /> : null}
      {discounts.error ? <QueryError error={discounts.error} onRetry={() => void discounts.refetch()} /> : null}
      {discounts.data && items.length === 0 ? <p className="rounded-xl border bg-card p-10 text-center text-sm text-muted-foreground">{filtered ? copy.emptyFiltered : copy.empty}</p> : null}
      {items.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow className="hover:bg-transparent">
                <TableHead>{copy.columns.discount}</TableHead>
                <TableHead>{copy.columns.value}</TableHead>
                <TableHead className="hidden sm:table-cell">{copy.columns.method}</TableHead>
                <TableHead>{copy.columns.status}</TableHead>
                <TableHead className="hidden lg:table-cell">{copy.columns.period}</TableHead>
                <TableHead className="text-end">{copy.columns.uses}</TableHead>
                <TableHead className="hidden text-end md:table-cell">{copy.columns.sales}</TableHead>
                <TableHead className="hidden text-end md:table-cell">{copy.columns.codes}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="py-3">
                    <button type="button" className="flex flex-col items-start gap-0.5 text-start" onClick={() => setTarget({ mode: 'edit', id: item.id })}>
                      <span className="font-medium underline-offset-4 hover:underline" dir="auto">
                        {item.name}
                      </span>
                      <span className="text-xs text-muted-foreground" dir="auto">
                        {item.title.ar}
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{valueLabel(locale, copy, item)}</TableCell>
                  <TableCell className="hidden sm:table-cell">{copy.methods[item.method]}</TableCell>
                  <TableCell>
                    <StatusBadge tone={STATUS_TONE[item.status]}>{copy.statuses[item.status]}</StatusBadge>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{periodLabel(locale, copy, item.startsAt, item.endsAt)}</TableCell>
                  <TableCell className="text-end tabular-nums">{usesLabel(locale, copy, item.uses, item.usageLimit)}</TableCell>
                  <TableCell className="hidden text-end whitespace-nowrap tabular-nums md:table-cell">{formatMoney(locale, item.sales)}</TableCell>
                  <TableCell className="hidden text-end tabular-nums md:table-cell">{item.method === 'code' ? formatNumber(locale, item.codes) : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {discounts.data ? (
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular-nums">{fill(copy.total, { count: formatNumber(locale, discounts.data.total) })}</span>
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
      <DiscountSheet target={target} onTargetChange={setTarget} canWrite={canWrite} />
    </div>
  );
};
