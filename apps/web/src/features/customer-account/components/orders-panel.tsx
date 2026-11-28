'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listOrders } from '@/features/customer-auth/api';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { localizePath } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { formatOrderTotal } from '../schemas';

type StatusCopy = Dictionary['customer']['accountArea']['orders']['statuses'];

/** Known statuses get a label; an unknown one is shown as sent rather than hidden. */
const statusLabel = (status: string, statuses: StatusCopy): string =>
  Object.entries(statuses).find(([key]) => key === status)?.[1] ?? status;

export const OrdersPanel = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.customer.accountArea.orders;
  const [page, setPage] = useState(1);
  const orders = useQuery({ queryKey: ['customer', 'orders', page], queryFn: () => listOrders(page), placeholderData: keepPreviousData });

  if (orders.isPending) return <Spinner />;
  if (orders.error) return <FormMessage tone="error">{errorMessage(orders.error, t.errors)}</FormMessage>;
  const { items, total, pageSize } = orders.data;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{copy.number}</TableHead>
                  <TableHead>{copy.date}</TableHead>
                  <TableHead>{copy.status}</TableHead>
                  <TableHead className="text-end">{copy.total}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell dir="ltr" className="text-start font-medium">
                      <Link href={localizePath(locale, `/account/orders/${encodeURIComponent(order.orderNumber)}`)} className="text-primary underline-offset-4 hover:underline">
                        {order.orderNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{formatDate(locale, order.createdAt)}</TableCell>
                    <TableCell>{statusLabel(order.status, copy.statuses)}</TableCell>
                    <TableCell className="text-end tabular-nums">{formatOrderTotal(locale, order.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {lastPage > 1 ? (
              <div className="mt-4 flex justify-between">
                <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  {copy.previous}
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
                  {copy.next}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
};
