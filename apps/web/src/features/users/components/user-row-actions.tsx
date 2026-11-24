'use client';

import type { UserResponse } from '@nuvora/contracts';
import {
  EyeIcon,
  KeyRoundIcon,
  LogOutIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PowerIcon,
  PowerOffIcon,
  ShieldIcon,
  Trash2Icon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCurrentUser } from '@/features/auth/use-session';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { userCapabilities } from '../access';

export type UserAction =
  | 'view'
  | 'edit'
  | 'changeRole'
  | 'resetPassword'
  | 'activate'
  | 'deactivate'
  | 'revokeSessions'
  | 'delete';

type UserRowActionsProps = { user: UserResponse; onAction: (action: UserAction, user: UserResponse) => void };

/** Only the actions this actor may perform on this user are listed. */
export const UserRowActions = ({ user, onAction }: UserRowActionsProps): ReactNode => {
  const actor = useCurrentUser();
  const { t } = useI18n();
  const copy = t.admin.users.actions;
  const can = userCapabilities(actor, user);
  const run = (action: UserAction) => () => onAction(action, user);
  const hasDangerZone = can.canChangeStatus || can.canRevokeSessions || can.canDelete;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={fill(t.admin.users.rowActions, { name: user.fullName })} />}
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={run('view')}>
            <EyeIcon aria-hidden />
            {copy.view}
          </DropdownMenuItem>
          {can.canEdit ? (
            <DropdownMenuItem onClick={run('edit')}>
              <PencilIcon aria-hidden />
              {copy.edit}
            </DropdownMenuItem>
          ) : null}
          {can.canChangeRole ? (
            <DropdownMenuItem onClick={run('changeRole')}>
              <ShieldIcon aria-hidden />
              {copy.changeRole}
            </DropdownMenuItem>
          ) : null}
          {can.canResetPassword ? (
            <DropdownMenuItem onClick={run('resetPassword')}>
              <KeyRoundIcon aria-hidden />
              {copy.resetPassword}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
        {hasDangerZone ? <DropdownMenuSeparator /> : null}
        <DropdownMenuGroup>
          {can.canChangeStatus && user.isActive ? (
            <DropdownMenuItem onClick={run('deactivate')}>
              <PowerOffIcon aria-hidden />
              {copy.deactivate}
            </DropdownMenuItem>
          ) : null}
          {can.canChangeStatus && !user.isActive ? (
            <DropdownMenuItem onClick={run('activate')}>
              <PowerIcon aria-hidden />
              {copy.activate}
            </DropdownMenuItem>
          ) : null}
          {can.canRevokeSessions && !can.isSelf ? (
            <DropdownMenuItem onClick={run('revokeSessions')}>
              <LogOutIcon aria-hidden />
              {copy.revokeSessions}
            </DropdownMenuItem>
          ) : null}
          {can.canDelete ? (
            <DropdownMenuItem variant="destructive" onClick={run('delete')}>
              <Trash2Icon aria-hidden />
              {copy.delete}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
