'use client';

import type { DeliveryMode, ShippingConnectionView } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { QueryError } from '@/features/admin/components/query-error';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { actionHint, digitsOnly, fieldErrors, sourceLabel, sourceVariant, toAmount, type ActionKey, type ActionState } from '../model';
import { ActionButton, OptionSelect, toOptionalNumber, useShippingMutation, useWilayaItems } from './shared';

type TabProps = { connection: ShippingConnectionView; actions: Readonly<Record<ActionKey, ActionState>> };

export const RatesTab = ({ connection, actions }: TabProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.shipping;
  const rates = useQuery({ queryKey: shippingKeys.rates(connection.id), queryFn: () => shippingApi.rates(connection.id) });
  const toggle = useShippingMutation((input: { id: string; isActive: boolean }) => shippingApi.updateRate(input.id, { isActive: input.isActive }), { invalidate: [shippingKeys.rates(connection.id)] });
  const sync = useShippingMutation(() => shippingApi.syncRates(connection.id), { invalidate: [shippingKeys.syncRuns(connection.id)], success: copy.history.started });
  const canEdit = actions.editMethods.enabled;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <CardDescription className="max-w-2xl">{copy.rates.lead}</CardDescription>
        <ActionButton state={actions.syncRates} hint={actionHint(actions.syncRates, copy, connection)} label={copy.rates.syncNow} onClick={() => sync.mutate(undefined)} variant="outline" disabled={sync.isPending} />
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rates.isError ? <QueryError error={rates.error} onRetry={() => void rates.refetch()} /> : null}
        {rates.isPending ? <Skeleton className="h-40 w-full" /> : null}
        {rates.data && rates.data.length === 0 ? <p className="text-sm text-muted-foreground">{copy.rates.empty}</p> : null}
        {rates.data && rates.data.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.rates.columns.place}</TableHead>
                <TableHead>{copy.rates.columns.method}</TableHead>
                <TableHead>{copy.rates.columns.band}</TableHead>
                <TableHead className="text-end">{copy.rates.columns.fee}</TableHead>
                <TableHead className="text-end">{copy.rates.columns.cost}</TableHead>
                <TableHead>{copy.rates.columns.source}</TableHead>
                <TableHead>{copy.rates.columns.state}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rates.data.map((rate) => (
                <TableRow key={rate.id} className={rate.isActive ? undefined : 'opacity-60'}>
                  <TableCell>{locale === 'ar' ? rate.wilaya.nameAr : rate.wilaya.nameFr}</TableCell>
                  <TableCell>{copy.deliveryModes[rate.deliveryMode]}</TableCell>
                  <TableCell>{rate.maxWeightGrams === null ? copy.rates.defaultBand : fill(copy.rates.upTo, { grams: rate.maxWeightGrams })}</TableCell>
                  <TableCell className="tabular text-end">{rate.customerFee}</TableCell>
                  <TableCell className="tabular text-end">{rate.carrierCost}</TableCell>
                  <TableCell>
                    <Badge variant={sourceVariant(rate.source)} title={rate.source === 'manual' ? undefined : copy.rates.readOnly}>
                      {sourceLabel(rate.source, copy)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {!rate.isActive ? <Badge variant="outline">{copy.rates.inactive}</Badge> : null}
                    {rate.isActive ? <Badge variant={rate.fresh ? 'secondary' : 'destructive'}>{rate.fresh ? copy.rates.fresh : copy.rates.stale}</Badge> : null}
                  </TableCell>
                  <TableCell className="text-end">
                    {canEdit && rate.source === 'manual' ? (
                      <Button size="sm" variant="ghost" onClick={() => toggle.mutate({ id: rate.id, isActive: !rate.isActive })}>
                        {rate.isActive ? copy.rates.switchOff : copy.rates.switchOn}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        {canEdit ? <AddRate connection={connection} /> : null}
      </CardContent>
    </Card>
  );
};

const AddRate = ({ connection }: { connection: ShippingConnectionView }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping;
  const [wilaya, setWilaya] = useState('');
  const [mode, setMode] = useState<DeliveryMode>(connection.enabledModes[0] ?? 'home');
  const [maxWeight, setMaxWeight] = useState('');
  const [fee, setFee] = useState('');
  const [cost, setCost] = useState('');
  const wilayas = useWilayaItems();
  const wilayaId = toOptionalNumber(wilaya);
  const add = useShippingMutation(
    () =>
      shippingApi.addRate(connection.id, {
        wilayaId: wilayaId ?? 0,
        deliveryMode: mode,
        maxWeightGrams: maxWeight === '' ? null : Number(maxWeight),
        customerFee: toAmount(fee) ?? '',
        carrierCost: toAmount(cost) ?? '',
      }),
    { invalidate: [shippingKeys.rates(connection.id)], success: copy.saved },
  );
  const errors = fieldErrors(add.error);
  const valid = wilayaId !== null && toAmount(fee) !== null && toAmount(cost) !== null;
  return (
    <div className="grid gap-3 rounded-lg border p-4 md:grid-cols-3 md:items-end lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_auto]">
      <Field>
        <FieldLabel htmlFor="rate-wilaya">{copy.coverage.wilaya}</FieldLabel>
        <OptionSelect id="rate-wilaya" value={wilaya} items={wilayas} onChange={setWilaya} />
      </Field>
      <Field>
        <FieldLabel htmlFor="rate-mode">{copy.rates.columns.method}</FieldLabel>
        <OptionSelect id="rate-mode" value={mode} items={connection.enabledModes.map((value) => ({ value, label: copy.deliveryModes[value] }))} onChange={(value) => setMode(value as DeliveryMode)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="rate-weight">{copy.rates.maxWeight}</FieldLabel>
        <Input id="rate-weight" inputMode="numeric" value={maxWeight} onChange={(event) => setMaxWeight(digitsOnly(event.target.value))} />
        <FieldDescription>{copy.rates.maxWeightHint}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="rate-fee">{copy.rates.fee}</FieldLabel>
        <Input id="rate-fee" inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} />
        {errors.customerFee ? <FieldError>{errors.customerFee}</FieldError> : null}
      </Field>
      <Field>
        <FieldLabel htmlFor="rate-cost">{copy.rates.cost}</FieldLabel>
        <Input id="rate-cost" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} />
      </Field>
      <Button type="button" disabled={!valid || add.isPending} onClick={() => add.mutate(undefined)}>
        {copy.rates.add}
      </Button>
    </div>
  );
};
