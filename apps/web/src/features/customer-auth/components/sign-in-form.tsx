'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { PasswordInput } from '@/components/forms/password-input';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { localizePath } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError, HttpStatus } from '@/services/api/api-error';
import { resendVerification } from '../api';
import { createSignInSchema, customerAuthNotice, type SignInValues } from '../schemas';
import { customerSignIn } from '../session/customer-session-store';
import { FormMessage } from './customer-auth-shell';
import { GoogleButton, OrSeparator } from './google-button';

/** Failures get specific copy; a 401 stays generic on purpose (no account enumeration). */
const signInErrorMessage = (error: unknown, t: Dictionary): string => {
  if (!(error instanceof ApiError)) return t.errors.unexpected;
  if (error.status === HttpStatus.unauthorized) return t.auth.errors.invalidCredentials;
  if (error.status === HttpStatus.tooManyRequests) return t.auth.errors.tooManyAttempts;
  return errorMessage(error, t.errors);
};

export const CustomerSignInForm = (): ReactNode => {
  const { locale, t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [formError, setFormError] = useState<string | null>(customerAuthNotice(searchParams, t));
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const schema = useMemo(() => createSignInSchema(t), [t]);
  const form = useForm<SignInValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    setUnverifiedEmail(null);
    try {
      const customer = await customerSignIn(values);
      router.replace(localizePath(locale, customer.onboardingComplete ? '/account' : '/account/welcome'));
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'email_not_verified') setUnverifiedEmail(values.email);
      else setFormError(signInErrorMessage(error, t));
      form.resetField('password');
    }
  });

  const resend = async (): Promise<void> => {
    if (!unverifiedEmail) return;
    try {
      await resendVerification(unverifiedEmail);
      setResent(true);
    } catch (error: unknown) {
      setFormError(errorMessage(error, t.errors));
    }
  };

  const { isSubmitting } = form.formState;
  const copy = t.customer.signIn;

  return (
    <div className="flex flex-col">
      <GoogleButton />
      <OrSeparator />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
        {unverifiedEmail ? (
          <FormMessage tone="info">
            <span className="flex flex-col items-start gap-2">
              {resent ? copy.resent : copy.notVerified}
              {resent ? null : (
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => void resend()}>
                  {copy.resend}
                </Button>
              )}
            </span>
          </FormMessage>
        ) : null}
        <FieldGroup>
          <Controller
            name="email"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="customer-email">{copy.email}</FieldLabel>
                <Input {...field} id="customer-email" type="email" inputMode="email" autoComplete="email" dir="ltr" className="h-10" aria-invalid={fieldState.invalid} />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            name="password"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="customer-password">{copy.password}</FieldLabel>
                  <Link href={localizePath(locale, '/forgot-password')} className="text-xs text-muted-foreground underline-offset-4 hover:underline">
                    {copy.forgot}
                  </Link>
                </div>
                <PasswordInput {...field} id="customer-password" autoComplete="current-password" aria-invalid={fieldState.invalid} />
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
