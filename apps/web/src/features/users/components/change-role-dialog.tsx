'use client';

import type { UserResponse } from '@nuvora/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { useChangeUserRole } from '../use-user-mutations';
import { RoleSelect } from './role-select';

type ChangeRoleDialogProps = { user: UserResponse | null; onOpenChange: (open: boolean) => void };

export const ChangeRoleDialog = ({ user, onOpenChange }: ChangeRoleDialogProps): ReactNode => (
  <Dialog open={Boolean(user)} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      {user ? <ChangeRoleForm user={user} onDone={() => onOpenChange(false)} /> : null}
    </DialogContent>
  </Dialog>
);

const ChangeRoleForm = ({ user, onDone }: { user: UserResponse; onDone: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.users.roleDialog;
  const [roleId, setRoleId] = useState('');
  const mutation = useChangeUserRole();

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!roleId) return;
    try {
      await mutation.mutateAsync({ id: user.id, roleId });
      onDone();
    } catch {
      // Reported by the mutation's error toast; the dialog stays open to retry.
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-6">
      <DialogHeader>
        <DialogTitle>{copy.title}</DialogTitle>
        <DialogDescription>{fill(copy.lead, { name: user.fullName })}</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="change-role">{t.admin.users.form.role}</FieldLabel>
        <RoleSelect id="change-role" value={roleId} onChange={setRoleId} excludeRoleId={user.role.id} />
        <FieldDescription>{t.admin.users.form.roleHint}</FieldDescription>
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={mutation.isPending}>
          {t.common.cancel}
        </Button>
        <Button type="submit" disabled={!roleId || mutation.isPending}>
          {mutation.isPending ? <Spinner data-icon="inline-start" /> : null}
          {copy.submit}
        </Button>
      </DialogFooter>
    </form>
  );
};
