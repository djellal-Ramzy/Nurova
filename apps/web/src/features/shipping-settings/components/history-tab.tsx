'use client';

import { SYNC_RUN_KINDS, type ShippingConnectionView, type SyncRunView } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { QueryError } from '@/features/admin/components/query-error';
import { formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';

const statusVariant = (run: SyncRunView): 'default' | 'secondary' | 'destructive' | 'outline' => {
  if (run.status === 'failed') return 'destructive';
  return run.status === 'succeeded' ? 'default' : 'secondary';
};

/** Synchronisations and imports of a connection; checkout data comes from the last good one of each kind. */
export const HistoryTab = ({ connection }: { connection: ShippingConnectionView }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.shipping.history;
  const runs = useQuery({ queryKey: shippingKeys.syncRuns(connection.id), queryFn: () => shippingApi.syncRuns(connection.id) });

  return (
    <Card>
      <CardHeader>
        <CardDescription>{copy.lead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {runs.isError ? <QueryError error={runs.error} onRetry={() => void runs.refetch()} /> : null}
        {runs.isPending ? <Skeleton className="h-32 w-full" /> : null}
        {runs.data ? (
          <>
            <dl className="grid gap-2 sm:grid-cols-3">
              {SYNC_RUN_KINDS.map((kind) => {
                const last = runs.data.lastSucceeded[kind];
                return (
                  <div key={kind} className="rounded-lg border p-3">
                    <dt className="text-sm text-muted-foreground">
                      {copy.kinds[kind]} · {copy.lastGood}
                    </dt>
                    <dd className="font-medium">{last ? formatDateTime(locale, last.finishedAt ?? last.startedAt) : copy.never}</dd>
                  </div>
                );
              })}
            </dl>
            {runs.data.runs.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
            {runs.data.runs.length > 0 ? (
              <Table>
                <TableBody>
                  {runs.data.runs.map((run) => (
                    <TableRow key={run.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(locale, run.startedAt)}</TableCell>
                      <TableCell>{copy.kinds[run.kind]}</TableCell>
                      <TableCell>
                        {copy.triggers[run.trigger]}
                        {run.fileName ? (
                          <span className="ms-1 text-muted-foreground" dir="ltr">
                            ({run.fileName})
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(run)}>{copy.statuses[run.status]}</Badge>
                      </TableCell>
                      <TableCell className="max-w-md text-sm text-destructive">{run.error}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
};
