'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PasswordViolation } from '@nuvora/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { PasswordInput } from '@/components/forms/password-input';
import { PasswordPolicyHints } from '@/components/forms/password-policy-hints';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { useCurrentUser } from '@/features/auth/use-session';
import type { Dictionary } from '@/i18n/dictionaries';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { accountApi, accountKeys } from '../api';

const MAX_PASSWORD_INPUT_LENGTH = 256;

const createSchema = (t: Dictionary) =>
  z
    .object({
      currentPassword: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
      newPassword: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
      confirmPassword: z.string().min(1, t.validation.required),
    })
    .refine((values) => values.newPassword === values.confirmPassword, {
      path: ['confirmPassword'],
      message: t.validation.passwordsDiffer,
    })
    .refine((values) => values.newPassword !== values.currentPassword, {
      path: ['newPassword'],
      message: t.validation.passwordSame,
    });

type Values = z.infer<ReturnType<typeof createSchema>>;
const EMPTY: Values = { currentPassword: '', newPassword: '', confirmPassword: '' };

export const ChangePasswordCard = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.account;
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const schema = useMemo(() => createSchema(t), [t]);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const newPassword = useWatch({ control: form.control, name: 'newPassword' });
  const [serverViolations, setServerViolations] = useState<readonly PasswordViolation[]>([]);

  const mutation = useMutation({
    mutationFn: (values: Values) =>
      accountApi.changePassword({ currentPassword: values.currentPassword, newPassword: values.newPassword }),
  });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync(values);
      toast.success(copy.passwordChanged);
      form.reset(EMPTY);
      // The API revoked every other session; refresh the device list.
      await queryClient.invalidateQueries({ queryKey: accountKeys.sessions });
    } catch (error: unknown) {
      if (!(error instanceof ApiError)) {
        toast.error(errorMessage(error, t.errors));
        return;
      }
      const fieldErrors: Partial<Record<NonNullable<ApiError['code']>, keyof Values>> = {
        invalid_current_password: 'currentPassword',
        password_unchanged: 'newPassword',
        password_policy: 'newPassword',
      };
      const field = error.code ? fieldErrors[error.code] : undefined;
      if (error.code && field) {
        setServerViolations(error.violations);
        form.setError(field, { message: t.errors.codes[error.code] }, { shouldFocus: true });
        return;
      }
      toast.error(errorMessage(error, t.errors));
    }
  });

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <CardTitle>{copy.passwordTitle}</CardTitle>
          <CardDescription>{copy.passwordLead}</CardDescription>
        </CardHeader>
        <CardContent className="py-4">
          {/* Lets password managers associate the new password with this account. */}
          <input type="email" name="username" autoComplete="username" value={user.email} readOnly hidden />
          <FieldGroup>
            <Controller
              name="currentPassword"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="current-password">{copy.currentPassword}</FieldLabel>
                  <PasswordInput {...field} id="current-password" autoComplete="current-password" aria-invalid={fieldState.invalid} />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="newPassword"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="new-password">{copy.newPassword}</FieldLabel>
                  <PasswordInput
                    {...field}
                    onChange={(event) => {
                      setServerViolations([]);
                      field.onChange(event);
                    }}
                    id="new-password"
                    autoComplete="new-password"
                    aria-invalid={fieldState.invalid}
                  />
                  <PasswordPolicyHints
                    password={newPassword}
                    context={{ email: user.email, fullName: user.fullName }}
                    serverViolations={serverViolations}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="confirmPassword"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="confirm-password">{copy.confirmPassword}</FieldLabel>
                  <PasswordInput {...field} id="confirm-password" autoComplete="new-password" aria-invalid={fieldState.invalid} />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
          </FieldGroup>
        </CardContent>
        <CardFooter className="justify-end border-t py-3">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? <Spinner data-icon="inline-start" /> : null}
            {copy.changePassword}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
};
