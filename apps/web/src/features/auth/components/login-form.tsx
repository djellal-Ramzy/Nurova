'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { PasswordInput } from '@/components/forms/password-input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import type { Dictionary } from '@/i18n/dictionaries';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError, HttpStatus } from '@/services/api/api-error';
import { NEXT_PARAM, safeAdminTarget } from '../redirects';
import { hasSessionHint, parseCookies } from '../session/csrf';
import { restoreSession, signIn } from '../session/session-store';
import { useSession } from '../use-session';

/** Mirrors LoginDto limits (apps/api/src/modules/auth/dto/auth.dto.ts). */
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 256;

const createLoginSchema = (t: Dictionary) =>
  z.object({
    email: z
      .string()
      .trim()
      .min(1, t.validation.required)
      .max(MAX_EMAIL_LENGTH, t.validation.emailTooLong)
      .pipe(z.email(t.validation.email)),
    password: z.string().min(1, t.validation.required).max(MAX_PASSWORD_LENGTH),
  });

type LoginValues = z.infer<ReturnType<typeof createLoginSchema>>;

/** Sign-in failures get specific copy; the API keeps 401 generic on purpose (no account enumeration). */
const loginErrorMessage = (error: unknown, t: Dictionary): string => {
  if (!(error instanceof ApiError)) return t.errors.unexpected;
  if (error.code === 'mfa_unsupported') return t.auth.errors.mfaUnsupported;
  if (error.status === HttpStatus.unauthorized) return t.auth.errors.invalidCredentials;
  if (error.status === HttpStatus.tooManyRequests) return t.auth.errors.tooManyAttempts;
  return errorMessage(error, t.errors);
};

export const LoginForm = (): ReactNode => {
  const { locale, t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const session = useSession();
  const target = safeAdminTarget(searchParams.get(NEXT_PARAM), locale);
  const [formError, setFormError] = useState<string | null>(null);

  const schema = useMemo(() => createLoginSchema(t), [t]);
  const form = useForm<LoginValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  // A still-valid session (refresh cookie) skips the form entirely.
  useEffect(() => {
    if (session.status === 'authenticated') {
      router.replace(target);
      return;
    }
    if (session.status !== 'unknown' || !hasSessionHint(parseCookies(document.cookie).keys())) return;
    const tryRestore = async (): Promise<void> => {
      try {
        await restoreSession();
      } catch (error: unknown) {
        setFormError(errorMessage(error, t.errors));
      }
    };
    void tryRestore();
  }, [session.status, router, target, t]);

  const notice =
    session.status === 'anonymous' && session.reason === 'expired' ? t.auth.sessionExpired : null;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await signIn(values);
      router.replace(target);
    } catch (error: unknown) {
      setFormError(loginErrorMessage(error, t));
      form.resetField('password');
      form.setFocus('password');
    }
  });

  const { isSubmitting } = form.formState;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {formError ? (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <FieldGroup>
        <Controller
          name="email"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="login-email">{t.auth.email}</FieldLabel>
              <Input
                {...field}
                id="login-email"
                type="email"
                inputMode="email"
                autoComplete="username"
                dir="ltr"
                className="h-10"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="password"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="login-password">{t.auth.password}</FieldLabel>
              <PasswordInput
                {...field}
                id="login-password"
                autoComplete="current-password"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </FieldGroup>

      <Button type="submit" size="lg" disabled={isSubmitting}>
        {isSubmitting ? <Spinner data-icon="inline-start" /> : null}
        {isSubmitting ? t.auth.submitting : t.auth.submit}
      </Button>
    </form>
  );
};
