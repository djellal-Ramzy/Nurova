'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { PasswordInput } from '@/components/forms/password-input';
import { PasswordPolicyHints } from '@/components/forms/password-policy-hints';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { confirmEmailChange, requestPasswordReset, resendVerification, resetPassword, verifyEmail } from '../api';
import { createEmailOnlySchema, createResetPasswordSchema, type EmailOnlyValues, type ResetPasswordValues } from '../schemas';
import { forgetCustomerSession } from '../session/customer-session-store';
import { FormMessage } from './customer-auth-shell';

/** One e-mail field and a submit button; shows `sentMessage` once the API answered. */
export const EmailRequestForm = ({
  submitLabel,
  sentMessage,
  send,
}: {
  submitLabel: string;
  sentMessage: string;
  send: (email: string) => Promise<unknown>;
}): ReactNode => {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const schema = useMemo(() => createEmailOnlySchema(t), [t]);
  const form = useForm<EmailOnlyValues>({ resolver: zodResolver(schema), defaultValues: { email: '' } });

  const onSubmit = form.handleSubmit(async ({ email }) => {
    setFormError(null);
    try {
      await send(email);
      setSent(true);
    } catch (error: unknown) {
      setFormError(errorMessage(error, t.errors));
    }
  });

  if (sent) return <FormMessage tone="info">{sentMessage}</FormMessage>;
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <Controller
        name="email"
        control={form.control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="request-email">{t.customer.signIn.email}</FieldLabel>
            <Input {...field} id="request-email" type="email" inputMode="email" autoComplete="email" dir="ltr" className="h-10" aria-invalid={fieldState.invalid} />
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? <Spinner data-icon="inline-start" /> : null}
        {submitLabel}
      </Button>
    </form>
  );
};

export const ForgotPasswordForm = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.customer.forgot;
  return <EmailRequestForm submitLabel={copy.submit} sentMessage={`${copy.sentTitle}. ${copy.sentBody}`} send={requestPasswordReset} />;
};

type ResetPasswordFormProps = {
  /** Customer reset by default; the staff page passes the owner endpoint and its own copy. */
  reset?: (token: string, newPassword: string) => Promise<void>;
  signInPath?: string;
  submitLabel?: string;
  doneMessage?: string;
};

export const ResetPasswordForm = ({
  reset = resetPassword,
  signInPath = '/sign-in',
  submitLabel,
  doneMessage,
}: ResetPasswordFormProps = {}): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.customer.reset;
  const token = useSearchParams().get('token');
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const schema = useMemo(() => createResetPasswordSchema(t), [t]);
  const form = useForm<ResetPasswordValues>({ resolver: zodResolver(schema), defaultValues: { newPassword: '', confirm: '' } });
  const newPassword = useWatch({ control: form.control, name: 'newPassword' });

  const onSubmit = form.handleSubmit(async (values) => {
    if (!token) return;
    setFormError(null);
    try {
      await reset(token, values.newPassword);
      // Every session ended server-side, this browser's included.
      forgetCustomerSession('signed-out');
      setDone(true);
    } catch (error: unknown) {
      setFormError(errorMessage(error, t.errors));
    }
  });

  if (!token) return <FormMessage tone="error">{copy.missingToken}</FormMessage>;
  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage tone="info">{doneMessage ?? copy.done}</FormMessage>
        <Link href={localizePath(locale, signInPath)} className="text-sm underline underline-offset-4">{t.customer.signIn.title}</Link>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <FieldGroup>
        <Controller
          name="newPassword"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="reset-password">{copy.newPassword}</FieldLabel>
              <PasswordInput {...field} id="reset-password" autoComplete="new-password" aria-invalid={fieldState.invalid} />
              <PasswordPolicyHints password={newPassword} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="confirm"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="reset-confirm">{copy.confirm}</FieldLabel>
              <PasswordInput {...field} id="reset-confirm" autoComplete="new-password" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </FieldGroup>
      <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? <Spinner data-icon="inline-start" /> : null}
        {submitLabel ?? copy.submit}
      </Button>
    </form>
  );
};

/** Runs `action` once with the link's token (Strict Mode mounts effects twice; a token works once). */
const useTokenAction = (action: (token: string) => Promise<void>): { status: 'working' | 'failed'; error: string | null } => {
  const { t } = useI18n();
  const token = useSearchParams().get('token');
  const started = useRef(false);
  const [state, setState] = useState<{ status: 'working' | 'failed'; error: string | null }>({ status: 'working', error: null });

  useEffect(() => {
    if (started.current || !token) return;
    started.current = true;
    const run = async (): Promise<void> => {
      try {
        await action(token);
      } catch (error: unknown) {
        setState({ status: 'failed', error: errorMessage(error, t.errors) });
      }
    };
    void run();
  }, [action, token, t]);

  // A link without a token never reaches the API.
  return token ? state : { status: 'failed', error: t.customer.reset.missingToken };
};

/**
 * The link proves the mailbox; the password chosen at sign-up proves who
 * signed up. Nothing is sent until the person submits: a mail scanner that
 * opens the link cannot use it.
 */
export const VerifyEmail = (): ReactNode => {
  const { locale, t } = useI18n();
  const router = useRouter();
  const copy = t.customer.verify;
  const token = useSearchParams().get('token');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [linkUnusable, setLinkUnusable] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!token || !password) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await verifyEmail(token, password);
      router.replace(localizePath(locale, '/account'));
    } catch (error: unknown) {
      setFormError(errorMessage(error, t.errors));
      // A wrong password keeps the link usable; anything else means it is spent.
      setLinkUnusable(!(error instanceof ApiError && error.code === 'verification_password_mismatch'));
      setSubmitting(false);
    }
  };

  if (!token || linkUnusable) {
    return (
      <div className="flex flex-col gap-6">
        <FormMessage tone="error">{formError ?? copy.failed}</FormMessage>
        <p className="text-sm text-muted-foreground">{copy.resendPrompt}</p>
        <EmailRequestForm submitLabel={t.customer.signIn.resend} sentMessage={t.customer.signIn.resent} send={resendVerification} />
      </div>
    );
  }
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{copy.lead}</p>
      {formError ? <FormMessage tone="error">{formError}</FormMessage> : null}
      <Field>
        <FieldLabel htmlFor="verify-password">{t.customer.signIn.password}</FieldLabel>
        <PasswordInput id="verify-password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Button type="submit" size="lg" disabled={submitting || !password}>
        {submitting ? <Spinner data-icon="inline-start" /> : null}
        {copy.submit}
      </Button>
    </form>
  );
};

export const ConfirmEmailChange = (): ReactNode => {
  const { locale, t } = useI18n();
  const [done, setDone] = useState(false);
  const confirm = useMemo(
    () => async (token: string) => {
      await confirmEmailChange(token);
      forgetCustomerSession('signed-out');
      setDone(true);
    },
    [],
  );
  const { status, error } = useTokenAction(confirm);

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage tone="info">{t.customer.confirmEmail.done}</FormMessage>
        <Link href={localizePath(locale, '/sign-in')} className="text-sm underline underline-offset-4">{t.customer.signIn.title}</Link>
      </div>
    );
  }
  if (status === 'working') return <Spinner />;
  return <FormMessage tone="error">{error ?? t.customer.verify.failed}</FormMessage>;
};
