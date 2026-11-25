'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { localizePath } from '@/i18n/config';
import { formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { listCustomerAccounts } from '../api';
import { CustomerAccountDetailScreen } from './customer-account-detail-screen';

/** `?account=<id>` opens one account: a query parameter, not a dynamic route segment. */
export const ACCOUNT_PARAM = 'account';

export const CustomerAccountsRoute = (): ReactNode => {
  const id = useSearchParams().get(ACCOUNT_PARAM);
  return id ? <CustomerAccountDetailScreen id={id} /> : <CustomerAccountsScreen />;
};

export const CustomerAccountsScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customerAccounts;
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const accounts = useQuery({
    queryKey: ['customer-accounts', query, page],
    queryFn: () => listCustomerAccounts(query, page),
    placeholderData: keepPreviousData,
  });

  const search = (event: FormEvent): void => {
    event.preventDefault();
    setPage(1);
    setQuery(draft.trim());
  };

  const lastPage = accounts.data ? Math.max(1, Math.ceil(accounts.data.total / accounts.data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <form onSubmit={search} role="search" className="flex max-w-md gap-2">
        <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={copy.search} aria-label={copy.search} />
        <Button type="submit" variant="outline">{copy.search}</Button>
      </form>

      {accounts.isPending ? <Skeleton className="h-64 w-full rounded-xl" /> : null}
      {accounts.error ? <QueryError error={accounts.error} onRetry={() => void accounts.refetch()} /> : null}
      {accounts.data && accounts.data.items.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
      {accounts.data && accounts.data.items.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.columns.name}</TableHead>
              <TableHead>{copy.columns.email}</TableHead>
              <TableHead>{copy.columns.status}</TableHead>
              <TableHead>{copy.columns.created}</TableHead>
              <TableHead>{copy.columns.lastLogin}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.data.items.map((account) => (
              <TableRow key={account.id}>
                <TableCell>
                  <Link href={`${localizePath(locale, '/admin/customer-accounts')}?${ACCOUNT_PARAM}=${encodeURIComponent(account.id)}`} className="font-medium underline-offset-4 hover:underline">
                    {account.fullName}
                  </Link>
                </TableCell>
                <TableCell dir="ltr" className="text-start">{account.email}</TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-1">
                    <Badge variant={account.isActive ? 'secondary' : 'destructive'}>{account.isActive ? copy.active : copy.inactive}</Badge>
                    {account.emailVerified ? null : <Badge variant="outline">{copy.unverified}</Badge>}
                    {account.hasGoogle ? <Badge variant="outline">{copy.google}</Badge> : null}
                  </span>
                </TableCell>
                <TableCell>{formatDate(locale, account.createdAt)}</TableCell>
                <TableCell>{account.lastLoginAt ? formatDate(locale, account.lastLoginAt) : copy.never}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {lastPage > 1 ? (
        <div className="flex justify-between">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{copy.previous}</Button>
          <Button type="button" variant="outline" size="sm" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>{copy.next}</Button>
        </div>
      ) : null}
    </div>
  );
};
