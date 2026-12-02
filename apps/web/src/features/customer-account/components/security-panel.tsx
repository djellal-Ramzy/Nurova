'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { PasswordInput } from '@/components/forms/password-input';
import { PasswordPolicyHints } from '@/components/forms/password-policy-hints';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { describeUserAgent } from '@/features/account/user-agent';
import { changePassword, deleteAccount, listSessions, requestEmailChange, revokeSession, signOutEverywhere } from '@/features/customer-auth/api';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { forgetCustomerSession } from '@/features/customer-auth/session/customer-session-store';
import { localizePath } from '@/i18n/config';
import { formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import {
  createChangeEmailSchema,
  createChangePasswordSchema,
  createDeleteAccountSchema,
  type ChangeEmailValues,
  type ChangePasswordValues,
  type DeleteAccountValues,
} from '../schemas';
import { useCustomer } from './account-gate';

const SESSIONS_KEY = ['customer', 'sessions'] as const;

/** One labelled password field bound to a form. */
const PasswordField = <TValues extends FieldValues>({
  control,
  name,
  id,
  label,
  autoComplete,
}: {
  control: Control<TValues>;
  name: FieldPath<TValues>;
  id: string;
  label: string;
  autoComplete: string;
}): ReactNode => (
  <Controller
    name={name}
    control={control}
    render={({ field, fieldState }) => (
      <Field data-invalid={fieldState.invalid}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <PasswordInput {...field} value={String(field.value ?? '')} id={id} autoComplete={autoComplete} aria-invalid={fieldState.invalid} />
        <FieldError errors={[fieldState.error]} />
      </Field>
    )}
  />
);

const PasswordCard = (): ReactNode => {
  const { t } = useI18n();
  const customer = useCustomer();
  const copy = t.customer.accountArea.security;
  const schema = useMemo(() => createChangePasswordSchema(t), [t]);
  const form = useForm<ChangePasswordValues>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  const newPassword = useWatch({ control: form.control, name: 'newPassword' });
  const save = useMutation({
    mutationFn: (values: ChangePasswordValues) => changePassword(values.currentPassword, values.newPassword),
    onSuccess: () => form.reset(),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.passwordTitle}</CardTitle>
      </CardHeader>
      <CardContent>
        {customer.hasPassword ? (
          <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate className="flex flex-col gap-6">
            {save.error ? <FormMessage tone="error">{errorMessage(save.error, t.errors)}</FormMessage> : null}
            {save.isSuccess ? <FormMessage tone="info">{copy.passwordSaved}</FormMessage> : null}
            <FieldGroup>
              <PasswordField control={form.control} name="currentPassword" id="security-current" label={copy.currentPassword} autoComplete="current-password" />
              <PasswordField control={form.control} name="newPassword" id="security-new" label={t.customer.reset.newPassword} autoComplete="new-password" />
              <PasswordPolicyHints password={newPassword} context={{ email: customer.email, fullName: customer.fullName }} />
              <PasswordField control={form.control} name="confirm" id="security-confirm" label={t.customer.reset.confirm} autoComplete="new-password" />
            </FieldGroup>
            <Button type="submit" className="self-start" disabled={save.isPending}>
              {copy.savePassword}
            </Button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">{copy.noPassword}</p>
        )}
      </CardContent>
    </Card>
  );
};

const EmailCard = (): ReactNode => {
  const { t } = useI18n();
  const customer = useCustomer();
  const copy = t.customer.accountArea.security;
  const schema = useMemo(() => createChangeEmailSchema(t), [t]);
  const form = useForm<ChangeEmailValues>({ resolver: zodResolver(schema), defaultValues: { newEmail: '', password: '' } });
  const send = useMutation({ mutationFn: (values: ChangeEmailValues) => requestEmailChange(values.newEmail, values.password) });

  if (!customer.hasPassword) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.emailTitle}</CardTitle>
        <CardDescription dir="ltr">{customer.email}</CardDescription>
      </CardHeader>
      <CardContent>
        {send.isSuccess ? (
          <FormMessage tone="info">{copy.emailLinkSent}</FormMessage>
        ) : (
          <form onSubmit={form.handleSubmit((values) => send.mutate(values))} noValidate className="flex flex-col gap-6">
            {send.error ? <FormMessage tone="error">{errorMessage(send.error, t.errors)}</FormMessage> : null}
            <FieldGroup>
              <Controller
                name="newEmail"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="security-new-email">{copy.newEmail}</FieldLabel>
                    <Input {...field} id="security-new-email" type="email" dir="ltr" autoComplete="email" aria-invalid={fieldState.invalid} />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <PasswordField control={form.control} name="password" id="security-email-password" label={copy.currentPassword} autoComplete="current-password" />
            </FieldGroup>
            <Button type="submit" className="self-start" disabled={send.isPending}>
              {copy.sendEmailLink}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
};

const SessionsCard = (): ReactNode => {
  const { locale, t } = useI18n();
  const router = useRouter();
  const copy = t.customer.accountArea.security;
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: SESSIONS_KEY, queryFn: listSessions });
  const revoke = useMutation({ mutationFn: revokeSession, onSuccess: () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY }) });
  const everywhere = useMutation({
    mutationFn: signOutEverywhere,
    onSuccess: () => {
      forgetCustomerSession('signed-out');
      router.replace(localizePath(locale, '/sign-in'));
    },
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>{copy.sessionsTitle}</CardTitle>
        <Button type="button" variant="outline" size="sm" disabled={everywhere.isPending} onClick={() => everywhere.mutate()}>
          {copy.signOutEverywhere}
        </Button>
      </CardHeader>
      <CardContent>
        {sessions.isPending ? <Spinner /> : null}
        {sessions.error ?? revoke.error ?? everywhere.error ? (
          <FormMessage tone="error">{errorMessage(sessions.error ?? revoke.error ?? everywhere.error, t.errors)}</FormMessage>
        ) : null}
        <ul className="flex flex-col divide-y">
          {(sessions.data ?? []).map((session) => {
            const agent = describeUserAgent(session.userAgent);
            return (
              <li key={session.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span className="flex flex-col">
                  <span className="font-medium">{agent ? `${agent.browser} · ${agent.os}` : '—'}</span>
                  <span className="text-muted-foreground">{formatDateTime(locale, session.createdAt)}</span>
                </span>
                {session.current ? (
                  <span className="text-muted-foreground">{copy.thisDevice}</span>
                ) : (
                  <Button type="button" variant="ghost" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(session.id)}>
                    {copy.revoke}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
};

const DeleteCard = (): ReactNode => {
  const { locale, t } = useI18n();
  const router = useRouter();
  const customer = useCustomer();
  const copy = t.customer.accountArea.security;
  const schema = useMemo(() => createDeleteAccountSchema(t, customer.hasPassword), [t, customer.hasPassword]);
  const form = useForm<DeleteAccountValues>({ resolver: zodResolver(schema), defaultValues: { password: '' } });
  const [confirmed, setConfirmed] = useState(false);
  const remove = useMutation({
    mutationFn: (values: DeleteAccountValues) => deleteAccount(values.password || undefined),
    onSuccess: () => {
      forgetCustomerSession('signed-out');
      router.replace(localizePath(locale, '/'));
    },
  });

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>{copy.deleteTitle}</CardTitle>
        <CardDescription>{copy.deleteLead}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={form.handleSubmit((values) => {
            if (!confirmed && !window.confirm(copy.deleteConfirm)) return;
            setConfirmed(true);
            remove.mutate(values);
          })}
          noValidate
          className="flex flex-col gap-6"
        >
          {remove.error ? <FormMessage tone="error">{errorMessage(remove.error, t.errors)}</FormMessage> : null}
          {customer.hasPassword ? (
            <PasswordField control={form.control} name="password" id="security-delete-password" label={copy.currentPassword} autoComplete="current-password" />
          ) : (
            <p className="text-sm text-muted-foreground">{copy.deleteGoogleHint}</p>
          )}
          <Button type="submit" variant="destructive" className="self-start" disabled={remove.isPending}>
            {copy.deleteButton}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export const SecurityPanel = (): ReactNode => (
  <div className="flex flex-col gap-6">
    <PasswordCard />
    <EmailCard />
    <SessionsCard />
    <DeleteCard />
  </div>
);
