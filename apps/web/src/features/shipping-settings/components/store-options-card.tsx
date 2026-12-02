'use client';

import { STORE_SETTINGS, type SettingsValues } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { QueryError } from '@/features/admin/components/query-error';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { digitsOnly, fieldErrors } from '../model';
import { useShippingMutation } from './shared';

const LIMITS = STORE_SETTINGS.shipping;

/** Store-wide shipping options (settings namespace "shipping"); limits come from the shared definitions. */
export const StoreOptionsCard = ({ canWrite }: { canWrite: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping.options;
  const options = useQuery({ queryKey: shippingKeys.storeOptions, queryFn: shippingApi.storeOptions });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {options.isError ? <QueryError error={options.error} onRetry={() => void options.refetch()} /> : null}
        {options.isPending ? <Skeleton className="h-40 w-full" /> : null}
        {options.data ? <OptionsForm key={options.data.updatedAt ?? 'defaults'} values={options.data.values} canWrite={canWrite} /> : null}
      </CardContent>
    </Card>
  );
};

const OptionsForm = ({ values, canWrite }: { values: SettingsValues<'shipping'>; canWrite: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping.options;
  const [customerSelects, setCustomerSelects] = useState(values.customerSelectsProvider);
  const [weight, setWeight] = useState(String(values.defaultParcelWeightGrams));
  const [rateAge, setRateAge] = useState(String(values.rateMaxAgeHours));
  const save = useShippingMutation(
    () => shippingApi.saveStoreOptions({ customerSelectsProvider: customerSelects, defaultParcelWeightGrams: Number(weight), rateMaxAgeHours: Number(rateAge) }),
    { invalidate: [shippingKeys.storeOptions], success: t.admin.shipping.saved },
  );
  const errors = fieldErrors(save.error);
  const inRange = (value: string, limits: { min: number; max: number }): boolean => value !== '' && Number(value) >= limits.min && Number(value) <= limits.max;
  const valid = inRange(weight, LIMITS.defaultParcelWeightGrams) && inRange(rateAge, LIMITS.rateMaxAgeHours);

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <Field orientation="horizontal">
        <Switch id="option-customer-selects" checked={customerSelects} onCheckedChange={setCustomerSelects} disabled={!canWrite} />
        <div>
          <FieldLabel htmlFor="option-customer-selects">{copy.customerSelects}</FieldLabel>
          <FieldDescription>{copy.customerSelectsHint}</FieldDescription>
        </div>
      </Field>
      <Field>
        <FieldLabel htmlFor="option-weight">{copy.defaultWeight}</FieldLabel>
        <Input id="option-weight" inputMode="numeric" value={weight} onChange={(event) => setWeight(digitsOnly(event.target.value))} disabled={!canWrite} />
        <FieldDescription>{copy.defaultWeightHint}</FieldDescription>
        {errors.defaultParcelWeightGrams ? <FieldError>{errors.defaultParcelWeightGrams}</FieldError> : null}
      </Field>
      <Field>
        <FieldLabel htmlFor="option-rate-age">{copy.rateAge}</FieldLabel>
        <Input id="option-rate-age" inputMode="numeric" value={rateAge} onChange={(event) => setRateAge(digitsOnly(event.target.value))} disabled={!canWrite} />
        <FieldDescription>{copy.rateAgeHint}</FieldDescription>
        {errors.rateMaxAgeHours ? <FieldError>{errors.rateMaxAgeHours}</FieldError> : null}
      </Field>
      {canWrite ? (
        <Button type="button" className="self-start" disabled={!valid || save.isPending} onClick={() => save.mutate(undefined)}>
          {copy.save}
        </Button>
      ) : null}
    </div>
  );
};
