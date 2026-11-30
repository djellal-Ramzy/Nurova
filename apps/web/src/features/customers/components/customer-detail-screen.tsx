'use client';

import type { CustomerDetail } from '@nuvora/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PhoneIcon } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { formatMoney, formatRate } from '@/features/analytics/format';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { ACCOUNT_PARAM } from '@/features/customer-accounts/components/customer-accounts-screen';
import { orderHref, RISK_VARIANT, STATUS_VARIANT } from '@/features/orders-admin/components/orders-screen';
import { localizePath } from '@/i18n/config';
import { fill, formatDate, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { customersApi, customersKeys } from '../api';
import { telHref } from '../model';
import { CustomerNotes } from './customer-notes';
import { SegmentBadges } from './customers-screen';

/** One customer: what they bought, what came back, the risk picture and the team's notes. */
export const CustomerDetailScreen = ({ id }: { id: string }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customers;
  const user = useCurrentUser();
  const customer = useQuery({ queryKey: customersKeys.detail(id), queryFn: () => customersApi.detail(id) });

  if (customer.isPending) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (customer.error) return <QueryError error={customer.error} onRetry={() => void customer.refetch()} />;
  const data = customer.data;
  const dates = [data.firstOrderAt ? fill(copy.detail.firstOrder, { date: formatDate(locale, data.firstOrderAt) }) : null, data.lastOrderAt ? fill(copy.detail.lastOrder, { date: formatDate(locale, data.lastOrderAt) }) : null].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col gap-6">
      <Link href={localizePath(locale, '/admin/customers')} className="text-sm text-muted-foreground hover:text-foreground">
        {copy.back}
      </Link>
      <AdminPageHeader
        title={data.fullName}
        lead={dates || undefined}
        actions={
          <>
            <a href={telHref(data.phone)} className={buttonVariants({ variant: 'outline' })}>
              <PhoneIcon data-icon="inline-start" />
              <span dir="ltr" className="tabular-nums">{data.phone}</span>
            </a>
            {data.accountId && hasPermission(user, 'customers.read') ? (
              <Link href={`${localizePath(locale, '/admin/customer-accounts')}?${ACCOUNT_PARAM}=${encodeURIComponent(data.accountId)}`} className={buttonVariants({ variant: 'ghost' })}>
                {copy.detail.accountLink}
              </Link>
            ) : null}
          </>
        }
      />
      <SegmentBadges segments={data.segments} />

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:grid-cols-6">
        {[
          [copy.detail.orders, formatNumber(locale, data.orders)],
          [copy.detail.delivered, formatNumber(locale, data.delivered)],
          [copy.detail.refused, formatNumber(locale, data.refused)],
          [copy.detail.cancelled, formatNumber(locale, data.cancelled)],
          [copy.detail.money, formatMoney(locale, data.deliveredMoney)],
          [copy.detail.deliveryRate, formatRate(locale, data.deliveryRate)],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col gap-1 bg-card p-4">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-[family-name:var(--font-display)] text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <OrderHistory customerId={id} />
        </div>
        <div className="flex flex-col gap-6">
          <RiskCard customer={data} canManage={hasPermission(user, 'customers.manage_risk')} />
          <CustomerNotes customerId={id} notes={data.notes} canWrite={hasPermission(user, 'customers.write')} />
        </div>
      </div>
    </div>
  );
};

const OrderHistory = ({ customerId }: { customerId: string }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customers.detail;
  const statuses = t.admin.orders.statuses;
  const [page, setPage] = useState(1);
  const orders = useQuery({ queryKey: customersKeys.orders(customerId, page), queryFn: () => customersApi.orders(customerId, page), placeholderData: keepPreviousData });
  const lastPage = orders.data ? Math.max(1, Math.ceil(orders.data.total / orders.data.pageSize)) : 1;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.history}</CardTitle>
      </CardHeader>
      <CardContent>
        {orders.isPending ? <Skeleton className="h-40 w-full" /> : null}
        {orders.error ? <QueryError error={orders.error} onRetry={() => void orders.refetch()} /> : null}
        {orders.data && orders.data.items.length === 0 ? <p className="text-sm text-muted-foreground">{copy.noOrders}</p> : null}
        {orders.data && orders.data.items.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t.admin.orders.columns.order}</TableHead>
                <TableHead>{t.admin.orders.columns.date}</TableHead>
                <TableHead className="hidden sm:table-cell">{t.admin.orders.columns.destination}</TableHead>
                <TableHead>{t.admin.orders.columns.status}</TableHead>
                <TableHead className="text-end">{t.admin.orders.columns.total}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.data.items.map((order) => (
                <TableRow key={order.id}>
                  <TableCell>
                    <Link href={orderHref(locale, order.id)} dir="ltr" className="font-medium tabular-nums underline-offset-4 hover:underline">
                      {order.orderNumber}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{formatDate(locale, order.createdAt)}</TableCell>
                  <TableCell className="hidden sm:table-cell">{order.wilayaName}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[order.status]}>{statuses[order.status]}</Badge>
                  </TableCell>
                  <TableCell className="text-end whitespace-nowrap tabular-nums">{formatMoney(locale, order.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        {lastPage > 1 ? (
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t.admin.customers.previous}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
              {t.admin.customers.next}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};

/** Level, score and the reasons behind it; the trust / block / watchlist actions live on the risk screen. */
const RiskCard = ({ customer, canManage }: { customer: CustomerDetail; canManage: boolean }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customers;
  const rules: Readonly<Record<string, string>> = t.admin.orders.riskRules;
  const flags = [customer.override === 'trusted' ? copy.detail.trusted : null, customer.override === 'blocked' ? copy.detail.blocked : null, customer.watchlisted ? copy.detail.watchlisted : null].filter((flag): flag is string => flag !== null);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {copy.detail.riskTitle}
          {customer.riskLevel === 'unknown' ? <Badge variant="outline">{copy.risk.unknown}</Badge> : <Badge variant={RISK_VARIANT[customer.riskLevel]}>{copy.risk[customer.riskLevel]}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-xs text-muted-foreground tabular-nums">{fill(copy.detail.score, { score: formatNumber(locale, customer.riskScore) })}</p>
        {customer.riskReasons.length === 0 ? <p className="text-muted-foreground">{copy.detail.noReasons}</p> : null}
        <ul className="flex flex-col gap-1">
          {customer.riskReasons.map((reason) => (
            <li key={reason.key} className="flex justify-between gap-2">
              <span>{rules[reason.key] ?? reason.key}</span>
              <span dir="ltr" className="text-muted-foreground tabular-nums">
                {reason.weight > 0 ? `+${reason.weight}` : reason.weight}
              </span>
            </li>
          ))}
        </ul>
        {flags.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {flags.map((flag) => (
              <li key={flag}>
                <Badge variant="secondary">{flag}</Badge>
              </li>
            ))}
          </ul>
        ) : null}
        {canManage ? (
          <Link href={localizePath(locale, '/admin/risk')} className={buttonVariants({ variant: 'outline', size: 'sm', className: 'self-start' })}>
            {copy.detail.manageRisk}
          </Link>
        ) : null}
      </CardContent>
    </Card>
  );
};
