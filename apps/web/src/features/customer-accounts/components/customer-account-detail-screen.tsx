'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { useCurrentUser } from '@/features/auth/use-session';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { localizePath } from '@/i18n/config';
import { formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { canManageCustomerAccounts } from '../access';
import { getCustomerAccount, resendCustomerVerification, revokeCustomerSessions, setCustomerAccountStatus } from '../api';

const Row = ({ label, children }: { label: string; children: ReactNode }): ReactNode => (
  <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
    <dt className="w-44 shrink-0 text-sm text-muted-foreground">{label}</dt>
    <dd className="text-sm">{children}</dd>
  </div>
);

export const CustomerAccountDetailScreen = ({ id }: { id: string }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customerAccounts;
  const user = useCurrentUser();
  const canManage = canManageCustomerAccounts(user);
  const queryClient = useQueryClient();
  const key = ['customer-accounts', 'detail', id] as const;
  const account = useQuery({ queryKey: key, queryFn: () => getCustomerAccount(id) });

  const refresh = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['customer-accounts'] });
  };
  const status = useMutation({ mutationFn: (isActive: boolean) => setCustomerAccountStatus(id, isActive), onSuccess: refresh });
  const revoke = useMutation({ mutationFn: () => revokeCustomerSessions(id), onSuccess: refresh });
  const resend = useMutation({ mutationFn: () => resendCustomerVerification(id) });
  const failure = status.error ?? revoke.error ?? resend.error;
  const succeeded = status.isSuccess || revoke.isSuccess || resend.isSuccess;

  if (account.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (account.error) return <QueryError error={account.error} onRetry={() => void account.refetch()} />;
  const data = account.data;

  return (
    <div className="flex flex-col gap-6">
      <Link href={localizePath(locale, '/admin/customer-accounts')} className="text-sm text-muted-foreground hover:text-foreground">
        {copy.back}
      </Link>
      <AdminPageHeader
        title={data.fullName}
        actions={
          canManage ? (
            <>
              <Button
                type="button"
                variant={data.isActive ? 'destructive' : 'default'}
                disabled={status.isPending}
                onClick={() => {
                  if (!data.isActive || window.confirm(copy.deactivateConfirm)) status.mutate(!data.isActive);
                }}
              >
                {data.isActive ? copy.deactivate : copy.activate}
              </Button>
              <Button type="button" variant="outline" disabled={revoke.isPending || !data.activeSessions} onClick={() => revoke.mutate()}>
                {copy.revokeSessions}
              </Button>
              {data.emailVerified ? null : (
                <Button type="button" variant="outline" disabled={resend.isPending} onClick={() => resend.mutate()}>
                  {copy.resendVerification}
                </Button>
              )}
            </>
          ) : null
        }
      />
      {failure ? <FormMessage tone="error">{errorMessage(failure, t.errors)}</FormMessage> : null}
      {succeeded && !failure ? <FormMessage tone="info">{copy.done}</FormMessage> : null}
      <Card>
        <CardHeader>
          <CardTitle>{copy.details}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="divide-y">
            <Row label={copy.columns.email}>
              <span dir="ltr">{data.email}</span>{' '}
              <Badge variant="outline">{data.emailVerified ? copy.verified : copy.unverified}</Badge>
            </Row>
            <Row label={copy.columns.status}>{data.isActive ? copy.active : copy.inactive}</Row>
            <Row label={copy.phone}>
              <span dir="ltr">{data.phone ?? '—'}</span>
              {data.phone ? (
                <Link href={`${localizePath(locale, '/admin/customers')}?q=${encodeURIComponent(data.phone)}`} className="ms-3 text-sm underline-offset-4 hover:underline">
                  {t.admin.customers.openCustomer}
                </Link>
              ) : null}
            </Row>
            <Row label={copy.language}>{data.locale}</Row>
            <Row label={copy.password}>{data.hasPassword ? copy.hasPassword : copy.noPassword}</Row>
            <Row label={copy.google}>{data.hasGoogle ? '✓' : '—'}</Row>
            <Row label={copy.marketing}>{data.marketingEmailOptIn ? '✓' : '—'}</Row>
            <Row label={copy.activeSessions}>{data.activeSessions}</Row>
            <Row label={copy.columns.created}>{formatDateTime(locale, data.createdAt)}</Row>
            <Row label={copy.columns.lastLogin}>{data.lastLoginAt ? formatDateTime(locale, data.lastLoginAt) : copy.never}</Row>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
};
