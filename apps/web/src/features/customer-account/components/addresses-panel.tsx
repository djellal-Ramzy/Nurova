'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { AccountAddressResponse, CommuneOption, WilayaOption } from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { addAddress, deleteAddress, listAddresses, updateAddress } from '@/features/customer-auth/api';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import type { Locale } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { httpRequest } from '@/services/api/http';
import { createAddressSchema, type AddressOutput, type AddressValues } from '../schemas';

const ADDRESSES_KEY = ['customer', 'addresses'] as const;
const SELECT_CLASS = 'h-9 w-full rounded-md border bg-background px-3 text-sm';

const placeName = (place: { nameFr: string; nameAr: string }, locale: Locale): string => (locale === 'ar' ? place.nameAr : place.nameFr);

const EMPTY: AddressValues = { wilayaId: '', communeId: '', addressLine: '', landmark: '', isDefault: false };

const valuesOf = (address: AccountAddressResponse): AddressValues => ({
  wilayaId: String(address.wilaya.id),
  communeId: address.commune ? String(address.commune.id) : '',
  addressLine: address.addressLine ?? '',
  landmark: address.landmark ?? '',
  isDefault: address.isDefault,
});

const AddressForm = ({
  wilayas,
  editing,
  onDone,
}: {
  wilayas: readonly WilayaOption[];
  editing: AccountAddressResponse | null;
  onDone: () => void;
}): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.customer.accountArea.addresses;
  const queryClient = useQueryClient();
  const schema = useMemo(() => createAddressSchema(t), [t]);
  const form = useForm<AddressValues, unknown, AddressOutput>({ resolver: zodResolver(schema), defaultValues: editing ? valuesOf(editing) : EMPTY });
  const wilayaId = useWatch({ control: form.control, name: 'wilayaId' });
  const communes = useQuery({
    queryKey: ['geo', 'communes', wilayaId],
    queryFn: () => httpRequest<CommuneOption[]>(`/geo/wilayas/${encodeURIComponent(wilayaId)}/communes`),
    enabled: Boolean(wilayaId),
  });

  const save = useMutation({
    mutationFn: async (parsed: AddressOutput) => {
      const body = { ...parsed, addressLine: parsed.addressLine || null, landmark: parsed.landmark || null };
      return editing ? updateAddress(editing.id, body) : addAddress(body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY });
      onDone();
    },
  });

  return (
    <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate className="flex flex-col gap-6">
      {save.error ? <FormMessage tone="error">{errorMessage(save.error, t.errors)}</FormMessage> : null}
      <FieldGroup>
        <Controller
          name="wilayaId"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="address-wilaya">{copy.wilaya}</FieldLabel>
              <select
                id="address-wilaya"
                value={field.value}
                onChange={(event) => {
                  field.onChange(event.target.value);
                  form.setValue('communeId', '');
                }}
                aria-invalid={fieldState.invalid}
                className={SELECT_CLASS}
              >
                <option value="">{copy.choose}</option>
                {wilayas.map((wilaya) => (
                  <option key={wilaya.id} value={String(wilaya.id)}>
                    {wilaya.code} — {placeName(wilaya, locale)}
                  </option>
                ))}
              </select>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="communeId"
          control={form.control}
          render={({ field }) => (
            <Field>
              <FieldLabel htmlFor="address-commune">{copy.commune}</FieldLabel>
              <select id="address-commune" value={field.value} onChange={(event) => field.onChange(event.target.value)} disabled={!wilayaId} className={SELECT_CLASS}>
                <option value="">{copy.communeNone}</option>
                {(communes.data ?? []).map((commune) => (
                  <option key={commune.id} value={String(commune.id)}>
                    {placeName(commune, locale)}
                  </option>
                ))}
              </select>
            </Field>
          )}
        />
        <Controller
          name="addressLine"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="address-line">{copy.addressLine}</FieldLabel>
              <Input {...field} id="address-line" autoComplete="street-address" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="landmark"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="address-landmark">{copy.landmark}</FieldLabel>
              <Input {...field} id="address-landmark" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="isDefault"
          control={form.control}
          render={({ field }) => (
            <div className="flex items-center gap-3">
              <Checkbox id="address-default" checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
              <label htmlFor="address-default" className="text-sm">{copy.makeDefault}</label>
            </div>
          )}
        />
      </FieldGroup>
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? <Spinner data-icon="inline-start" /> : null}
          {copy.save}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  );
};

export const AddressesPanel = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.customer.accountArea.addresses;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<AccountAddressResponse | 'new' | null>(null);
  const addresses = useQuery({ queryKey: ADDRESSES_KEY, queryFn: listAddresses });
  const wilayas = useQuery({ queryKey: ['geo', 'wilayas'], queryFn: () => httpRequest<WilayaOption[]>('/geo/wilayas') });
  const remove = useMutation({
    mutationFn: deleteAddress,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY }),
  });

  if (addresses.isPending || wilayas.isPending) return <Spinner />;
  const failure = addresses.error ?? wilayas.error ?? remove.error;
  const canSave = (wilayas.data ?? []).length > 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>{copy.title}</CardTitle>
        {canSave && editing === null ? (
          <Button type="button" size="sm" onClick={() => setEditing('new')}>
            {copy.add}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {failure ? <FormMessage tone="error">{errorMessage(failure, t.errors)}</FormMessage> : null}
        {canSave ? null : <FormMessage tone="info">{copy.unavailable}</FormMessage>}
        {editing !== null && canSave ? (
          <AddressForm wilayas={wilayas.data ?? []} editing={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        ) : null}
        {(addresses.data ?? []).length === 0 && editing === null ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
        <ul className="flex flex-col divide-y">
          {(addresses.data ?? []).map((address) => (
            <li key={address.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">
                  {placeName(address.wilaya, locale)}
                  {address.commune ? ` — ${placeName(address.commune, locale)}` : ''}
                  {address.isDefault ? <Badge variant="secondary" className="ms-2">{copy.default}</Badge> : null}
                </span>
                {address.addressLine ? <span>{address.addressLine}</span> : null}
                {address.landmark ? <span className="text-muted-foreground">{address.landmark}</span> : null}
              </div>
              <div className="flex gap-1">
                {canSave ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(address)}>
                    {copy.edit}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(copy.deleteConfirm)) remove.mutate(address.id);
                  }}
                >
                  {copy.delete}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
};
