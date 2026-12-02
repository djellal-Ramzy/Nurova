'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CUSTOMER_LOCALES } from '@nuvora/contracts';
import { useMutation } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { fetchProfile, saveProfile, setMarketingConsent } from '@/features/customer-auth/api';
import { updateCustomerProfile } from '@/features/customer-auth/session/customer-session-store';
import { LOCALE_DEFINITIONS } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { createProfileSchema, type ProfileValues } from '../schemas';
import { useCustomer } from './account-gate';

export const ProfilePanel = (): ReactNode => {
  const { t } = useI18n();
  const customer = useCustomer();
  const copy = t.customer.accountArea.profile;
  const [saved, setSaved] = useState(false);
  const schema = useMemo(() => createProfileSchema(t), [t]);
  const form = useForm<ProfileValues>({
    resolver: zodResolver(schema),
    defaultValues: { fullName: customer.fullName, phone: customer.phone ?? '', locale: customer.locale },
  });

  const save = useMutation({
    mutationFn: async (values: ProfileValues) => {
      const parsed = schema.parse(values);
      return saveProfile({ fullName: parsed.fullName, phone: parsed.phone || null, locale: parsed.locale });
    },
    onSuccess: () => setSaved(true),
  });

  const consent = useMutation({
    mutationFn: async (granted: boolean) => {
      await setMarketingConsent(granted);
      updateCustomerProfile(await fetchProfile());
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setSaved(false);
    save.mutate(values);
  });

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{copy.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
            {save.error ? <FormMessage tone="error">{errorMessage(save.error, t.errors)}</FormMessage> : null}
            {saved ? <FormMessage tone="info">{copy.saved}</FormMessage> : null}
            <FieldGroup>
              <Controller
                name="fullName"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="profile-name">{copy.fullName}</FieldLabel>
                    <Input {...field} id="profile-name" autoComplete="name" aria-invalid={fieldState.invalid} />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                name="phone"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="profile-phone">{copy.phone}</FieldLabel>
                    <Input {...field} id="profile-phone" type="tel" dir="ltr" autoComplete="tel" aria-invalid={fieldState.invalid} />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                name="locale"
                control={form.control}
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="profile-locale">{copy.language}</FieldLabel>
                    <select
                      id="profile-locale"
                      value={field.value}
                      onChange={(event) => field.onChange(event.target.value)}
                      className="h-9 rounded-md border bg-background px-3 text-sm"
                    >
                      {CUSTOMER_LOCALES.map((locale) => (
                        <option key={locale} value={locale}>
                          {LOCALE_DEFINITIONS[locale].label}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              />
            </FieldGroup>
            <Button type="submit" className="self-start" disabled={save.isPending}>
              {copy.save}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{copy.marketingTitle}</CardTitle>
          <CardDescription>{copy.marketingHint}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {consent.error ? <FormMessage tone="error">{errorMessage(consent.error, t.errors)}</FormMessage> : null}
          <label className="flex items-center gap-3 text-sm">
            <Switch
              checked={customer.marketingEmailOptIn}
              disabled={consent.isPending}
              onCheckedChange={(checked) => consent.mutate(checked)}
            />
            {copy.marketingTitle}
          </label>
        </CardContent>
      </Card>
    </div>
  );
};
