'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { UserResponse } from '@nuvora/contracts';
import type { PasswordViolation } from '@nuvora/validation';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch, type Control } from 'react-hook-form';
import { PasswordInput } from '@/components/forms/password-input';
import { PasswordPolicyHints } from '@/components/forms/password-policy-hints';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { USER_LOCALES, type UserLocale } from '../api';
import {
  createUserSchema,
  editUserSchema,
  type CreateUserValues,
  type EditUserValues,
} from '../schemas';
import { useCreateUser, useUpdateUser } from '../use-user-mutations';
import { LocaleSelect } from './locale-select';
import { RoleSelect } from './role-select';

type UserFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Absent: create a user. Present: edit this user's profile. */
  user?: UserResponse;
};

const isUserLocale = (value: string): value is UserLocale =>
  (USER_LOCALES as readonly string[]).includes(value);

/** The users table defaults to "fr"; anything unexpected falls back to the same default. */
const toUserLocale = (value: string): UserLocale => (isUserLocale(value) ? value : 'fr');

const EMPTY_CREATE: CreateUserValues = {
  fullName: '',
  email: '',
  phone: '',
  locale: 'fr',
  roleId: '',
  password: '',
};

export const UserFormDialog = ({ open, onOpenChange, user }: UserFormDialogProps): ReactNode => {
  const close = (): void => onOpenChange(false);

  const form = user ? <EditForm user={user} onDone={close} /> : <CreateForm onDone={close} />;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Keep the dialog within the viewport. */}
      {open ? (
        <DialogContent className="flex max-h-[90dvh] min-h-0 flex-col overflow-hidden sm:max-w-lg">
          {form}
        </DialogContent>
      ) : null}
    </Dialog>
  );
};

const CreateForm = ({ onDone }: { onDone: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.users.form;

  const schema = useMemo(() => createUserSchema(t), [t]);

  const form = useForm<CreateUserValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY_CREATE,
  });

  const mutation = useCreateUser({ silentErrors: true });

  const [formError, setFormError] = useState<string | null>(null);
  const [serverViolations, setServerViolations] = useState<readonly PasswordViolation[]>([]);

  const [password, email, fullName] = useWatch({
    control: form.control,
    name: ['password', 'email', 'fullName'],
  });

  const onSubmit = form.handleSubmit(async ({ phone, ...values }) => {
    setFormError(null);

    try {
      await mutation.mutateAsync({
        ...values,
        ...(phone ? { phone } : {}),
      });

      onDone();
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'email_taken') {
        form.setError('email', { message: t.errors.codes.email_taken }, { shouldFocus: true });
      } else if (error instanceof ApiError && error.code === 'password_policy') {
        setServerViolations(error.violations);

        form.setError(
          'password',
          { message: t.errors.codes.password_policy },
          { shouldFocus: true },
        );
      } else if (error instanceof ApiError && error.code === 'unknown_role') {
        form.setError('roleId', {
          message: t.errors.codes.unknown_role,
        });
      } else {
        setFormError(errorMessage(error, t.errors));
      }
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-1 flex-col gap-6">
      {/* Fixed header */}
      <DialogHeader className="shrink-0">
        <DialogTitle>{copy.createTitle}</DialogTitle>
        <DialogDescription>{copy.createLead}</DialogDescription>
      </DialogHeader>

      {formError ? (
        <Alert variant="destructive" className="shrink-0">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      {/* Scrollable form content */}
      <FieldGroup className="min-h-0 flex-1 overflow-y-auto overscroll-contain pe-2">
        <ProfileFields control={form.control} />

        <Controller
          name="roleId"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="user-role">{copy.role}</FieldLabel>

              <RoleSelect
                id="user-role"
                value={field.value}
                onChange={field.onChange}
                invalid={fieldState.invalid}
              />

              <FieldDescription>{copy.roleHint}</FieldDescription>

              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        <Controller
          name="password"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="user-password">{copy.password}</FieldLabel>

              <PasswordInput
                {...field}
                onChange={(event) => {
                  setServerViolations([]);
                  field.onChange(event);
                }}
                id="user-password"
                autoComplete="new-password"
                aria-invalid={fieldState.invalid}
              />

              <PasswordPolicyHints
                password={password}
                context={{ email, fullName }}
                serverViolations={serverViolations}
              />

              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </FieldGroup>

      {/* Fixed footer */}
      <FormFooter
        isPending={mutation.isPending}
        submitLabel={copy.submitCreate}
        onCancel={onDone}
      />
    </form>
  );
};

const EditForm = ({ user, onDone }: { user: UserResponse; onDone: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.users.form;

  const schema = useMemo(() => editUserSchema(t), [t]);

  const form = useForm<EditUserValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: user.fullName,
      email: user.email,
      phone: user.phone ?? '',
      locale: toUserLocale(user.locale),
    },
  });

  const mutation = useUpdateUser({ silentErrors: true });

  const [formError, setFormError] = useState<string | null>(null);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);

    // Only changed fields are sent.
    const dirty = form.formState.dirtyFields;

    const input = {
      ...(dirty.fullName ? { fullName: values.fullName } : {}),
      ...(dirty.email ? { email: values.email } : {}),
      ...(dirty.phone ? { phone: values.phone || null } : {}),
      ...(dirty.locale ? { locale: values.locale } : {}),
    };

    if (!Object.keys(input).length) {
      onDone();
      return;
    }

    try {
      await mutation.mutateAsync({
        id: user.id,
        input,
      });

      onDone();
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'email_taken') {
        form.setError('email', { message: t.errors.codes.email_taken }, { shouldFocus: true });
      } else {
        setFormError(errorMessage(error, t.errors));
      }
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-1 flex-col gap-6">
      {/* Fixed header */}
      <DialogHeader className="shrink-0">
        <DialogTitle>{copy.editTitle}</DialogTitle>
        <DialogDescription>{copy.editLead}</DialogDescription>
      </DialogHeader>

      {formError ? (
        <Alert variant="destructive" className="shrink-0">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      {/* Scrollable form content */}
      <FieldGroup className="min-h-0 flex-1 overflow-y-auto overscroll-contain pe-2">
        <ProfileFields control={form.control} />
      </FieldGroup>

      {/* Fixed footer */}
      <FormFooter isPending={mutation.isPending} submitLabel={copy.submitEdit} onCancel={onDone} />
    </form>
  );
};

/** Name, email, phone and language: shared by create and edit forms. */
const ProfileFields = ({
  control,
}: {
  control: Control<EditUserValues> | Control<CreateUserValues>;
}): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.users.form;

  // The shared fields have identical types in both forms.
  const shared = control as Control<EditUserValues>;

  return (
    <>
      <Controller
        name="fullName"
        control={shared}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="user-name">{copy.fullName}</FieldLabel>

            <Input
              {...field}
              id="user-name"
              autoComplete="off"
              className="h-10"
              aria-invalid={fieldState.invalid}
            />

            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />

      <Controller
        name="email"
        control={shared}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="user-email">{copy.email}</FieldLabel>

            <Input
              {...field}
              id="user-email"
              type="email"
              dir="ltr"
              autoComplete="off"
              className="h-10"
              aria-invalid={fieldState.invalid}
            />

            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <Controller
          name="phone"
          control={shared}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="user-phone">
                {copy.phone}{' '}
                <span className="font-normal text-muted-foreground">({t.common.optional})</span>
              </FieldLabel>

              <Input
                {...field}
                id="user-phone"
                type="tel"
                dir="ltr"
                inputMode="tel"
                className="h-10"
                aria-invalid={fieldState.invalid}
              />

              {fieldState.error ? (
                <FieldError errors={[fieldState.error]} />
              ) : (
                <FieldDescription>{copy.phoneHint}</FieldDescription>
              )}
            </Field>
          )}
        />

        <Controller
          name="locale"
          control={shared}
          render={({ field }) => (
            <Field>
              <FieldLabel htmlFor="user-locale">{copy.language}</FieldLabel>

              <LocaleSelect id="user-locale" value={field.value} onChange={field.onChange} />
            </Field>
          )}
        />
      </div>
    </>
  );
};

const FormFooter = ({
  isPending,
  submitLabel,
  onCancel,
}: {
  isPending: boolean;
  submitLabel: string;
  onCancel: () => void;
}): ReactNode => {
  const { t } = useI18n();

  return (
    <DialogFooter className="shrink-0 border-t bg-background pt-4">
      <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
        {t.common.cancel}
      </Button>

      <Button type="submit" disabled={isPending}>
        {isPending ? <Spinner data-icon="inline-start" /> : null}

        {submitLabel}
      </Button>
    </DialogFooter>
  );
};
