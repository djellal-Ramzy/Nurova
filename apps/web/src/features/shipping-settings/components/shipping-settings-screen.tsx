'use client';

import type { ShippingProviderItem } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { TruckIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { fill, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { providerName } from '../model';
import { ConnectDialog } from './connect-dialog';
import { ConnectionPanel } from './connection-panel';
import { RulesCard } from './rules-card';
import { StoreOptionsCard } from './store-options-card';

/** Settings → Shipping Providers: catalogue, connections, routing and store options. */
export const ShippingSettingsScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.shipping;
  const user = useCurrentUser();
  const canManage = hasPermission(user, 'shipping.manage');
  const providers = useQuery({ queryKey: shippingKeys.providers, queryFn: shippingApi.providers });
  const connections = useQuery({ queryKey: shippingKeys.connections, queryFn: shippingApi.connections });
  const [openId, setOpenId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<ShippingProviderItem | null>(null);
  const [tab, setTab] = useState('connections');

  const opened = connections.data?.find((connection) => connection.id === openId) ?? null;
  if (opened) {
    return (
      <>
        <AdminPageHeader title={copy.title} lead={copy.lead} />
        <ConnectionPanel connection={opened} provider={providers.data?.find((provider) => provider.id === opened.provider.id)} onBack={() => setOpenId(null)} />
      </>
    );
  }

  if (providers.isError || connections.isError) {
    return (
      <>
        <AdminPageHeader title={copy.title} lead={copy.lead} />
        <QueryError
          error={providers.error ?? connections.error}
          onRetry={() => {
            void providers.refetch();
            void connections.refetch();
          }}
        />
      </>
    );
  }

  return (
    <>
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
        <TabsList>
          <TabsTrigger value="connections">{copy.tabs.connections}</TabsTrigger>
          <TabsTrigger value="catalogue">{copy.tabs.catalogue}</TabsTrigger>
          <TabsTrigger value="rules">{copy.tabs.rules}</TabsTrigger>
          {hasPermission(user, 'settings.read') ? <TabsTrigger value="options">{copy.tabs.options}</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="connections">
          <Card>
            <CardHeader>
              <CardTitle>{copy.connections.title}</CardTitle>
            </CardHeader>
            <CardContent>
              {connections.isPending ? <Skeleton className="h-32 w-full" /> : null}
              {connections.data && connections.data.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <TruckIcon />
                    </EmptyMedia>
                    <EmptyTitle>{copy.connections.empty}</EmptyTitle>
                  </EmptyHeader>
                  <Button variant="outline" onClick={() => setTab('catalogue')}>
                    {copy.tabs.catalogue}
                  </Button>
                </Empty>
              ) : null}
              {connections.data && connections.data.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{copy.connect.label}</TableHead>
                      <TableHead>{copy.connect.mode}</TableHead>
                      <TableHead>{copy.coverage.columns.status}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {connections.data.map((connection) => (
                      <TableRow key={connection.id} className={connection.status === 'disconnected' ? 'opacity-60' : undefined}>
                        <TableCell>
                          <span className="font-medium">{connection.label}</span>
                          <span className="block text-xs text-muted-foreground">
                            {providerName(connection.provider, copy)} · {connection.lastTestedAt ? fill(copy.connections.lastTested, { date: formatDateTime(locale, connection.lastTestedAt) }) : copy.connections.neverTested}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{copy.connections.modes[connection.connectionMode]}</Badge>
                          {connection.isDefault ? (
                            <Badge variant="secondary" className="ms-1">
                              {copy.connections.default}
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge variant={connection.status === 'connected' ? 'default' : 'secondary'}>{copy.connections.statuses[connection.status]}</Badge>
                        </TableCell>
                        <TableCell className="text-end">
                          <Button size="sm" variant="ghost" onClick={() => setOpenId(connection.id)}>
                            {copy.connections.open}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="catalogue">
          <Card>
            <CardHeader>
              <CardTitle>{copy.catalogue.title}</CardTitle>
              <CardDescription className="max-w-2xl">{copy.catalogue.lead}</CardDescription>
            </CardHeader>
            <CardContent>
              {providers.isPending ? <Skeleton className="h-48 w-full" /> : null}
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {(providers.data ?? []).map((provider) => (
                  <li key={provider.id} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium">{providerName(provider, copy)}</span>
                      <Badge variant={provider.connectionModes.includes('api') ? 'default' : 'outline'}>
                        {provider.connectionModes.includes('api') ? copy.catalogue.apiAvailable : copy.catalogue.manualOnly}
                      </Badge>
                    </div>
                    <EmptyDescription className="text-start text-xs">{copy.catalogue.statuses[provider.catalogueStatus]}</EmptyDescription>
                    {canManage ? (
                      <Button size="sm" variant="outline" className="self-start" onClick={() => setConnecting(provider)}>
                        {copy.catalogue.connect}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rules">
          <RulesCard providers={providers.data ?? []} canManage={canManage} />
        </TabsContent>

        {hasPermission(user, 'settings.read') ? (
          <TabsContent value="options">
            <StoreOptionsCard canWrite={hasPermission(user, 'settings.write')} />
          </TabsContent>
        ) : null}
      </Tabs>

      <ConnectDialog
        provider={connecting}
        onClose={() => setConnecting(null)}
        onConnected={(id) => {
          setConnecting(null);
          setOpenId(id);
        }}
      />
    </>
  );
};
