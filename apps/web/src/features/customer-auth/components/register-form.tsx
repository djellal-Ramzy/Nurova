'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { TERMS_VERSION } from '@nuvora/contracts';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { PasswordInput } from '@/components/forms/password-input';
import { PasswordPolicyHints } from '@/components/forms/password-policy-hints';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { registerCustomer } from '../api';
import { createRegisterSchema, type RegisterValues } from '../schemas';
import { FormMessage } from './customer-auth-shell';
import { GoogleButton, OrSeparator } from './google-button';

const EMPTY: RegisterValues = { fullName: '', email: '', phone: '', password: '', marketingOptIn: false, acceptTerms: false };

export const RegisterForm = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.customer.register;
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const schema = useMemo(() => createRegisterSchema(t), [t]);
  const form = useForm<RegisterValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const [password, email, fullName] = useWatch({ control: form.control, name: ['password', 'email', 'fullName'] });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    const parsed = schema.parse(values);
    try {
      await registerCustomer({
        email: parsed.email,
        password: parsed.password,
        fullName: parsed.fullName,
        ...(parsed.phone ? { phone: parsed.phone } : {}),
        locale,
        marketingOptIn: parsed.marketingOptIn,
        acceptTerms: true,
        termsVersion: TERMS_VERSION,
      });
      setSentTo(parsed.email);
    } catch (error: unknown) {
      setFormError(error instanceof ApiError ? errorMessage(error, t.errors) : t.errors.unexpected);
    }
  });

  if (sentTo) {
    return (
      <FormMessage tone="info">
        <span className="flex flex-col gap-1">
          <strong>{copy.checkTitle}</strong>
          <span>{copy.checkBody}</span>
          <span dir="ltr" className="text-start font-medium">{sentTo}</span>
        </span>
      </FormMessage>
    );
  }

  const { isSubmitting } = form.formState;

  return (
    <div className="flex flex-col">
      <GoogleButton />
      <OrSeparator />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
        <FieldGroup>
          <Controller
            name="fullName"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="register-name">{copy.fullName}</FieldLabel>
                <Input {...field} id="register-name" autoComplete="name" className="h-10" aria-invalid={fieldState.invalid} />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            name="email"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="register-email">{t.customer.signIn.email}</FieldLabel>
                <Input {...field} id="register-email" type="email" inputMode="email" autoComplete="email" dir="ltr" className="h-10" aria-invalid={fieldState.invalid} />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            name="phone"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="register-phone">{copy.phone}</FieldLabel>
                <Input {...field} id="register-phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" className="h-10" aria-invalid={fieldState.invalid} />
                <FieldDescription>{copy.phoneHint}</FieldDescription>
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            name="password"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="register-password">{t.customer.signIn.password}</FieldLabel>
                <PasswordInput {...field} id="register-password" autoComplete="new-password" aria-invalid={fieldState.invalid} />
                <PasswordPolicyHints password={password} context={{ email, fullName }} />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            name="marketingOptIn"
            control={form.control}
            render={({ field }) => (
              <div className="flex items-start gap-3">
                <Checkbox id="register-marketing" checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} className="mt-0.5" />
                <label htmlFor="register-marketing" className="text-sm">{copy.marketing}</label>
              </div>
            )}
          />
          <Controller
            name="acceptTerms"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="register-terms"
                    checked={field.value}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                    aria-invalid={fieldState.invalid}
                    className="mt-0.5"
                  />
                  <label htmlFor="register-terms" className="text-sm">
                    {copy.terms}{' '}
                    <Link href={localizePath(locale, '/terms')} target="_blank" className="underline underline-offset-4">{copy.termsLink}</Link>
                    {' · '}
                    <Link href={localizePath(locale, '/privacy')} target="_blank" className="underline underline-offset-4">{copy.privacyLink}</Link>
                  </label>
                </div>
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
        </FieldGroup>
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? <Spinner data-icon="inline-start" /> : null}
          {copy.submit}
        </Button>
      </form>
    </div>
  );
};
