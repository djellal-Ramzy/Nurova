'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { UserResponse } from '@nuvora/contracts';
import type { PasswordViolation } from '@nuvora/validation';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { PasswordInput } from '@/components/forms/password-input';
import { PasswordPolicyHints } from '@/components/forms/password-policy-hints';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { newPasswordSchema, type NewPasswordValues } from '../schemas';
import { useResetUserPassword } from '../use-user-mutations';

type ResetPasswordDialogProps = { user: UserResponse | null; onOpenChange: (open: boolean) => void };

export const ResetPasswordDialog = ({ user, onOpenChange }: ResetPasswordDialogProps): ReactNode => (
  <Dialog open={Boolean(user)} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      {user ? <ResetPasswordForm user={user} onDone={() => onOpenChange(false)} /> : null}
    </DialogContent>
  </Dialog>
);

const ResetPasswordForm = ({ user, onDone }: { user: UserResponse; onDone: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.users.passwordDialog;
  const schema = useMemo(() => newPasswordSchema(t), [t]);
  const form = useForm<NewPasswordValues>({ resolver: zodResolver(schema), defaultValues: { newPassword: '' } });
  const newPassword = useWatch({ control: form.control, name: 'newPassword' });
  const mutation = useResetUserPassword({ silentErrors: true });
  const [serverViolations, setServerViolations] = useState<readonly PasswordViolation[]>([]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync({ id: user.id, newPassword: values.newPassword });
      onDone();
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'password_policy') {
        setServerViolations(error.violations);
        form.setError('newPassword', { message: t.errors.codes.password_policy }, { shouldFocus: true });
        return;
      }
      toast.error(errorMessage(error, t.errors));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <DialogHeader>
        <DialogTitle>{copy.title}</DialogTitle>
        <DialogDescription>{fill(copy.lead, { name: user.fullName })}</DialogDescription>
      </DialogHeader>
      <Controller
        name="newPassword"
        control={form.control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="reset-password">{copy.newPassword}</FieldLabel>
            <PasswordInput
              {...field}
              onChange={(event) => {
                setServerViolations([]);
                field.onChange(event);
              }}
              id="reset-password"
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
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={mutation.isPending}>
          {t.common.cancel}
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? <Spinner data-icon="inline-start" /> : null}
          {copy.submit}
        </Button>
      </DialogFooter>
    </form>
  );
};
