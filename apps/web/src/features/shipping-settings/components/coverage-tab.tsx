'use client';

import type { MappingStatus, ShippingConnectionView } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { QueryError } from '@/features/admin/components/query-error';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { actionHint, sourceLabel, sourceVariant, type ActionKey, type ActionState } from '../model';
import { ActionButton, OptionSelect, placeName, toOptionalNumber, useCommuneItems, useShippingMutation, useWilayaItems } from './shared';

const STATUS_FILTERS = ['all', 'suggested', 'confirmed', 'rejected'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

type TabProps = { connection: ShippingConnectionView; actions: Readonly<Record<ActionKey, ActionState>> };

export const CoverageTab = ({ connection, actions }: TabProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.shipping;
  const [filter, setFilter] = useState<StatusFilter>('all');
  const status: MappingStatus | null = filter === 'all' ? null : filter;
  const mappings = useQuery({ queryKey: shippingKeys.mappings(connection.id, status), queryFn: () => shippingApi.mappings(connection.id, status) });
  const refresh = [['shipping', 'mappings', connection.id] as const];
  const decide = useShippingMutation((input: { id: string; status: 'confirmed' | 'rejected' }) => shippingApi.decide(input.id, { status: input.status }), { invalidate: refresh });
  const sync = useShippingMutation(() => shippingApi.syncLocations(connection.id), { invalidate: [shippingKeys.syncRuns(connection.id)], success: copy.history.started });
  const canEdit = actions.editMethods.enabled;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <CardDescription className="max-w-2xl">{copy.coverage.lead}</CardDescription>
        <ActionButton state={actions.syncLocations} hint={actionHint(actions.syncLocations, copy, connection)} label={copy.coverage.syncNow} onClick={() => sync.mutate(undefined)} variant="outline" disabled={sync.isPending} />
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="max-w-56">
          <Field>
            <FieldLabel htmlFor="coverage-filter">{copy.coverage.filter}</FieldLabel>
            <OptionSelect
              id="coverage-filter"
              value={filter}
              onChange={(value) => setFilter(value as StatusFilter)}
              items={STATUS_FILTERS.map((value) => ({ value, label: value === 'all' ? copy.coverage.all : copy.coverage.statuses[value] }))}
            />
          </Field>
        </div>
        {mappings.isError ? <QueryError error={mappings.error} onRetry={() => void mappings.refetch()} /> : null}
        {mappings.isPending ? <Skeleton className="h-40 w-full" /> : null}
        {mappings.data && mappings.data.items.length === 0 ? <p className="text-sm text-muted-foreground">{copy.coverage.empty}</p> : null}
        {mappings.data && mappings.data.items.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.coverage.columns.place}</TableHead>
                <TableHead>{copy.coverage.columns.methods}</TableHead>
                <TableHead>{copy.coverage.columns.source}</TableHead>
                <TableHead>{copy.coverage.columns.status}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {mappings.data.items.map((mapping) => (
                <TableRow key={mapping.id}>
                  <TableCell>
                    {placeName(mapping, locale, copy.coverage.wholeWilaya)}
                    {mapping.isDeliverable === false ? <span className="ms-2 text-xs text-destructive">{copy.coverage.notServed}</span> : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {[mapping.supportsHome !== false ? copy.deliveryModes.home : null, mapping.supportsStopDesk !== false ? copy.deliveryModes.stop_desk : null].filter(Boolean).join(' · ')}
                  </TableCell>
                  <TableCell>
                    <Badge variant={sourceVariant(mapping.source)}>{sourceLabel(mapping.source, copy)}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={mapping.status === 'confirmed' ? 'default' : 'outline'}>{copy.coverage.statuses[mapping.status]}</Badge>
                  </TableCell>
                  <TableCell className="text-end">
                    {canEdit && mapping.status !== 'confirmed' ? (
                      <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: mapping.id, status: 'confirmed' })}>
                        {copy.coverage.confirm}
                      </Button>
                    ) : null}
                    {canEdit && mapping.status !== 'rejected' && mapping.source !== 'manual' ? (
                      <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: mapping.id, status: 'rejected' })}>
                        {copy.coverage.reject}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        {canEdit ? <AddCoverage connectionId={connection.id} /> : null}
      </CardContent>
    </Card>
  );
};

const AddCoverage = ({ connectionId }: { connectionId: string }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping;
  const [wilaya, setWilaya] = useState('');
  const [commune, setCommune] = useState('');
  const [home, setHome] = useState(true);
  const [stopDesk, setStopDesk] = useState(true);
  const wilayaId = toOptionalNumber(wilaya);
  const wilayas = useWilayaItems();
  const communes = useCommuneItems(wilayaId, copy.coverage.anyCommune);
  const add = useShippingMutation(
    () => shippingApi.addCoverage(connectionId, { wilayaId: wilayaId ?? 0, communeId: toOptionalNumber(commune), supportsHome: home, supportsStopDesk: stopDesk }),
    { invalidate: [['shipping', 'mappings', connectionId] as const], success: copy.saved },
  );
  return (
    <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
      <Field>
        <FieldLabel htmlFor="coverage-wilaya">{copy.coverage.wilaya}</FieldLabel>
        <OptionSelect
          id="coverage-wilaya"
          value={wilaya}
          items={wilayas}
          onChange={(value) => {
            setWilaya(value);
            setCommune('');
          }}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="coverage-commune">{copy.coverage.commune}</FieldLabel>
        <OptionSelect id="coverage-commune" value={commune} items={communes} onChange={setCommune} disabled={wilayaId === null} />
      </Field>
      <div className="flex gap-3 text-sm">
        <label className="flex items-center gap-2">
          <Checkbox checked={home} onCheckedChange={(checked) => setHome(checked === true)} />
          {copy.deliveryModes.home}
        </label>
        <label className="flex items-center gap-2">
          <Checkbox checked={stopDesk} onCheckedChange={(checked) => setStopDesk(checked === true)} />
          {copy.deliveryModes.stop_desk}
        </label>
      </div>
      <Button type="button" disabled={wilayaId === null || (!home && !stopDesk) || add.isPending} onClick={() => add.mutate(undefined)}>
        {copy.coverage.add}
      </Button>
    </div>
  );
};
