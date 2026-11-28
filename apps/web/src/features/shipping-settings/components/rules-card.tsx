'use client';

import type { DeliveryMode, ShippingProviderItem } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { QueryError } from '@/features/admin/components/query-error';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { digitsOnly, providerName, toAmount } from '../model';
import { OptionSelect, toOptionalNumber, useShippingMutation, useWilayaItems } from './shared';

const DEFAULT_PRIORITY = '100';
const ANY = '';

/** Routing rules: which provider serves a destination first when customers do not choose. */
export const RulesCard = ({ providers, canManage }: { providers: readonly ShippingProviderItem[]; canManage: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping.rules;
  const rules = useQuery({ queryKey: shippingKeys.rules, queryFn: shippingApi.rules });
  const wilayaItems = useWilayaItems();
  const wilayaName = (id: number | null): string => (id === null ? copy.everywhere : (wilayaItems.find((item) => item.value === String(id))?.label ?? String(id)));
  const toggle = useShippingMutation((input: { id: string; isActive: boolean }) => shippingApi.updateRule(input.id, { isActive: input.isActive }), { invalidate: [shippingKeys.rules] });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription className="max-w-2xl">{copy.lead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rules.isError ? <QueryError error={rules.error} onRetry={() => void rules.refetch()} /> : null}
        {rules.isPending ? <Skeleton className="h-24 w-full" /> : null}
        {rules.data && rules.data.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
        {rules.data && rules.data.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.columns.priority}</TableHead>
                <TableHead>{copy.columns.provider}</TableHead>
                <TableHead>{copy.columns.scope}</TableHead>
                <TableHead>{copy.columns.freeFrom}</TableHead>
                <TableHead>{copy.columns.active}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.data.map((rule) => (
                <TableRow key={rule.id}>
                  <TableCell className="tabular">{rule.priority}</TableCell>
                  <TableCell>{providerName(rule.provider, t.admin.shipping)}</TableCell>
                  <TableCell>
                    {wilayaName(rule.wilayaId)} · {rule.deliveryMode ? t.admin.shipping.deliveryModes[rule.deliveryMode] : copy.anyMethod}
                  </TableCell>
                  <TableCell className="tabular">{rule.freeShippingMin ?? '—'}</TableCell>
                  <TableCell>
                    <Switch checked={rule.isActive} disabled={!canManage} onCheckedChange={(isActive) => toggle.mutate({ id: rule.id, isActive })} aria-label={copy.columns.active} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        {canManage ? <AddRule providers={providers} /> : null}
      </CardContent>
    </Card>
  );
};

const AddRule = ({ providers }: { providers: readonly ShippingProviderItem[] }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping.rules;
  const [providerId, setProviderId] = useState('');
  const [wilaya, setWilaya] = useState(ANY);
  const [mode, setMode] = useState(ANY);
  const [priority, setPriority] = useState(DEFAULT_PRIORITY);
  const [freeFrom, setFreeFrom] = useState('');
  const wilayas = useWilayaItems(copy.everywhere);
  const freeShippingMin = freeFrom.trim() === '' ? null : toAmount(freeFrom);
  const add = useShippingMutation(
    () =>
      shippingApi.addRule({
        providerId,
        wilayaId: toOptionalNumber(wilaya),
        deliveryMode: mode === ANY ? null : (mode as DeliveryMode),
        priority: Number(priority),
        freeShippingMin,
      }),
    { invalidate: [shippingKeys.rules], success: t.admin.shipping.saved },
  );
  const valid = providerId !== '' && priority !== '' && (freeFrom.trim() === '' || freeShippingMin !== null);
  return (
    <div className="grid gap-3 rounded-lg border p-4 md:grid-cols-3 md:items-end lg:grid-cols-[1.3fr_1.3fr_1fr_0.7fr_1fr_auto]">
      <Field>
        <FieldLabel htmlFor="rule-provider">{copy.provider}</FieldLabel>
        <OptionSelect id="rule-provider" value={providerId} items={providers.map((provider) => ({ value: provider.id, label: providerName(provider, t.admin.shipping) }))} onChange={setProviderId} />
      </Field>
      <Field>
        <FieldLabel htmlFor="rule-wilaya">{copy.wilaya}</FieldLabel>
        <OptionSelect id="rule-wilaya" value={wilaya} items={wilayas} onChange={setWilaya} />
      </Field>
      <Field>
        <FieldLabel htmlFor="rule-mode">{copy.method}</FieldLabel>
        <OptionSelect
          id="rule-mode"
          value={mode}
          items={[{ value: ANY, label: copy.anyMethod }, ...(['home', 'stop_desk'] as const).map((value) => ({ value, label: t.admin.shipping.deliveryModes[value] }))]}
          onChange={setMode}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="rule-priority">{copy.priority}</FieldLabel>
        <Input id="rule-priority" inputMode="numeric" value={priority} onChange={(event) => setPriority(digitsOnly(event.target.value))} />
      </Field>
      <Field>
        <FieldLabel htmlFor="rule-free">{copy.freeShippingMin}</FieldLabel>
        <Input id="rule-free" inputMode="decimal" value={freeFrom} onChange={(event) => setFreeFrom(event.target.value)} />
      </Field>
      <Button type="button" disabled={!valid || add.isPending} onClick={() => add.mutate(undefined)}>
        {copy.add}
      </Button>
    </div>
  );
};
