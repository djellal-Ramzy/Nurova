'use client';

import { ALL_PERMISSION_KEYS } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  ActivityIcon,
  KeyRoundIcon,
  MonitorSmartphoneIcon,
  ShieldCheckIcon,
  UserPlusIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { LIVE_ADMIN_MODULES, PLANNED_MODULE_KEYS } from '@/config/capabilities';
import { accountApi, accountKeys } from '@/features/account/api';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { rolesApi, rolesKeys } from '@/features/roles/api';
import { systemApi, systemKeys } from '@/features/system/api';
import { usersApi, usersKeys } from '@/features/users/api';
import { CashBandSkeleton } from '@/features/dashboard/components/cash-band';
import { DashboardScreen } from '@/features/dashboard/components/dashboard-screen';
import { localizePath } from '@/i18n/config';
import { fill, formatDateTime, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { AdminPageHeader } from '../components/admin-page-header';
import { roleLabel } from '../labels';
import { CatalogInsights } from './catalog-insights';

/** One user per page is enough: only `meta.totalItems` is read. */
const COUNT_ONLY_QUERY = { page: 1, pageSize: 1 } as const;

type StatCardProps = {
  icon: LucideIcon;
  title: string;
  hint: string;
  value: ReactNode;
  isLoading: boolean;
};

const StatCard = ({ icon: Icon, title, hint, value, isLoading }: StatCardProps): ReactNode => (
  <Card size="sm">
    <CardHeader>
      <CardDescription>{title}</CardDescription>
      <CardAction>
        <Icon aria-hidden className="size-4 text-muted-foreground" />
      </CardAction>
      <CardTitle className="tabular type-h1">
        {isLoading ? <Skeleton className="h-9 w-16" /> : value}
      </CardTitle>
    </CardHeader>
    <CardFooter className="text-xs text-muted-foreground">{hint}</CardFooter>
  </Card>
);

const Unavailable = (): ReactNode => <span className="text-muted-foreground">—</span>;

export const OverviewScreen = (): ReactNode => {
  const user = useCurrentUser();
  const { locale, t } = useI18n();
  const copy = t.admin.overview;
  const canReadUsers = hasPermission(user, 'users.read');
  const canReadRoles = hasPermission(user, 'roles.read');
  const canWriteUsers = hasPermission(user, 'users.write');
  const canReadReports = hasPermission(user, 'reports.read');

  const users = useQuery({
    queryKey: usersKeys.list(COUNT_ONLY_QUERY),
    queryFn: ({ signal }) => usersApi.list(COUNT_ONLY_QUERY, signal),
    enabled: canReadUsers,
  });
  const roles = useQuery({ queryKey: rolesKeys.all, queryFn: rolesApi.list, enabled: canReadRoles });
  const sessions = useQuery({ queryKey: accountKeys.sessions, queryFn: accountApi.sessions });
  const health = useQuery({ queryKey: systemKeys.health, queryFn: systemApi.health, retry: false });

  const adminHref = (path: string): string => localizePath(locale, `/admin${path}`);
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;

  return (
    <>
      <AdminPageHeader title={fill(copy.greeting, { name: firstName })} lead={copy.lead} />

      {canReadReports ? (
        <div className="mb-6">
          <Suspense fallback={<CashBandSkeleton />}>
            <DashboardScreen />
          </Suspense>
        </div>
      ) : null}

      <section aria-label={copy.title} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={UsersIcon}
          title={copy.teamCard}
          hint={copy.teamHint}
          isLoading={canReadUsers && users.isPending}
          value={users.data ? formatNumber(locale, users.data.meta.totalItems) : <Unavailable />}
        />
        <StatCard
          icon={ShieldCheckIcon}
          title={copy.rolesCard}
          hint={copy.rolesHint}
          isLoading={canReadRoles && roles.isPending}
          value={roles.data ? formatNumber(locale, roles.data.length) : <Unavailable />}
        />
        <StatCard
          icon={MonitorSmartphoneIcon}
          title={copy.sessionsCard}
          hint={copy.sessionsHint}
          isLoading={sessions.isPending}
          value={sessions.data ? formatNumber(locale, sessions.data.length) : <Unavailable />}
        />
        <StatCard
          icon={ActivityIcon}
          title={copy.apiCard}
          hint={copy.apiHint}
          isLoading={health.isPending}
          value={
            <StatusBadge tone={health.data?.ok ? 'success' : 'danger'}>
              {health.data?.ok ? copy.apiOnline : copy.apiOffline}
            </StatusBadge>
          }
        />
      </section>

      <CatalogInsights />

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{copy.accessTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">{copy.accessRole}</dt>
                <dd className="mt-1 font-medium">{roleLabel(user.role, t)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{copy.accessPermissions}</dt>
                <dd className="tabular mt-1 font-medium">
                  {fill(copy.accessPermissionsValue, {
                    count: formatNumber(locale, user.permissions.length),
                    total: formatNumber(locale, ALL_PERMISSION_KEYS.length),
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{copy.accessLastLogin}</dt>
                <dd className="mt-1 font-medium">
                  {user.lastLoginAt ? formatDateTime(locale, user.lastLoginAt) : t.common.never}
                </dd>
              </div>
            </dl>
          </CardContent>
          <CardFooter>
            <Link href={adminHref('/account')} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {copy.accessManage}
            </Link>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{copy.quickTitle}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1">
            {canWriteUsers ? (
              <Link href={`${adminHref('/users')}?create=1`} className={buttonVariants({ variant: 'ghost', className: 'justify-start' })}>
                <UserPlusIcon data-icon="inline-start" />
                {copy.quickNewUser}
              </Link>
            ) : null}
            {canReadRoles ? (
              <Link href={adminHref('/roles')} className={buttonVariants({ variant: 'ghost', className: 'justify-start' })}>
                <ShieldCheckIcon data-icon="inline-start" />
                {copy.quickRoles}
              </Link>
            ) : null}
            <Link href={adminHref('/account')} className={buttonVariants({ variant: 'ghost', className: 'justify-start' })}>
              <KeyRoundIcon data-icon="inline-start" />
              {copy.quickSecurity}
            </Link>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{copy.modulesTitle}</CardTitle>
          <CardDescription>
            {fill(copy.modulesBody, {
              live: formatNumber(locale, LIVE_ADMIN_MODULES.length),
              planned: formatNumber(locale, PLANNED_MODULE_KEYS.length),
            })}
          </CardDescription>
          <CardAction>
            <Link href={adminHref('/modules')} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {copy.modulesAction}
            </Link>
          </CardAction>
        </CardHeader>
      </Card>
    </>
  );
};
