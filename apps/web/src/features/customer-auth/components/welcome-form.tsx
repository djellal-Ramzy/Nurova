'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { TERMS_VERSION } from '@nuvora/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldGroup } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { completeOnboarding } from '../api';
import { createWelcomeSchema, type WelcomeValues } from '../schemas';
import { restoreCustomerSession } from '../session/customer-session-store';
import { useCustomerSession } from '../use-customer-session';
import { FormMessage } from './customer-auth-shell';

/** First Google sign-up: terms (required) and the marketing choice, before the account is usable. */
export const WelcomeForm = (): ReactNode => {
  const { locale, t } = useI18n();
  const router = useRouter();
  const session = useCustomerSession();
  const copy = t.customer.register;
  const [formError, setFormError] = useState<string | null>(null);
  const schema = useMemo(() => createWelcomeSchema(t), [t]);
  const form = useForm<WelcomeValues>({ resolver: zodResolver(schema), defaultValues: { marketingOptIn: false, acceptTerms: false } });

  // Arriving from Google: the session exists only as the refresh cookie.
  useEffect(() => {
    if (session.status === 'unknown') void restoreCustomerSession();
    if (session.status === 'anonymous') router.replace(localizePath(locale, '/sign-in'));
    if (session.status === 'authenticated' && session.customer.onboardingComplete) router.replace(localizePath(locale, '/account'));
  }, [session, router, locale]);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await completeOnboarding({ acceptTerms: true, termsVersion: TERMS_VERSION, marketingOptIn: values.marketingOptIn });
      router.replace(localizePath(locale, '/account'));
    } catch (error: unknown) {
      setFormError(errorMessage(error, t.errors));
    }
  });

  if (session.status !== 'authenticated') return <Spinner />;
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <FieldGroup>
        <Controller
          name="acceptTerms"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <div className="flex items-start gap-3">
                <Checkbox id="welcome-terms" checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} aria-invalid={fieldState.invalid} className="mt-0.5" />
                <label htmlFor="welcome-terms" className="text-sm">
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
        <Controller
          name="marketingOptIn"
          control={form.control}
          render={({ field }) => (
            <div className="flex items-start gap-3">
              <Checkbox id="welcome-marketing" checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} className="mt-0.5" />
              <label htmlFor="welcome-marketing" className="text-sm">{copy.marketing}</label>
            </div>
          )}
        />
      </FieldGroup>
      <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? <Spinner data-icon="inline-start" /> : null}
        {t.customer.welcome.submit}
      </Button>
    </form>
  );
};
