'use client';

import type { UserResponse } from '@nuvora/contracts';
import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { rolesKeys } from '../roles/api';
import { usersApi, usersKeys, type CreateUserRequest, type UpdateUserRequest } from './api';

type MutationOptions = { silentErrors?: boolean };

/**
 * A user mutation with one success toast named after the action, one
 * localized error toast (unless the caller maps errors onto form fields),
 * and a refetch of every list it affects.
 */
const useUserMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  successMessage: string,
  { silentErrors = false }: MutationOptions,
): UseMutationResult<TResult, Error, TVariables> => {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      toast.success(successMessage);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: usersKeys.all }),
        // Role member counts change when users are created, deleted or moved.
        queryClient.invalidateQueries({ queryKey: rolesKeys.all }),
      ]);
    },
    onError: (error) => {
      if (!silentErrors) toast.error(errorMessage(error, t.errors));
    },
  });
};

export const useCreateUser = (options: MutationOptions = {}) =>
  useUserMutation((input: CreateUserRequest) => usersApi.create(input), useI18n().t.admin.users.toast.created, options);

export const useUpdateUser = (options: MutationOptions = {}) =>
  useUserMutation(
    ({ id, input }: { id: string; input: UpdateUserRequest }) => usersApi.update(id, input),
    useI18n().t.admin.users.toast.updated,
    options,
  );

export const useChangeUserRole = (options: MutationOptions = {}) =>
  useUserMutation(
    ({ id, roleId }: { id: string; roleId: string }) => usersApi.changeRole(id, roleId),
    useI18n().t.admin.users.toast.roleChanged,
    options,
  );

export const useResetUserPassword = (options: MutationOptions = {}) =>
  useUserMutation(
    ({ id, newPassword }: { id: string; newPassword: string }) => usersApi.resetPassword(id, newPassword),
    useI18n().t.admin.users.toast.passwordReset,
    options,
  );

/** Actions confirmed in a dialog and reported by toast. */
export const useUserActions = () => {
  const copy = useI18n().t.admin.users.toast;
  return {
    activate: useUserMutation((user: UserResponse) => usersApi.setStatus(user.id, true), copy.activated, {}),
    deactivate: useUserMutation((user: UserResponse) => usersApi.setStatus(user.id, false), copy.deactivated, {}),
    revokeSessions: useUserMutation((user: UserResponse) => usersApi.revokeSessions(user.id), copy.sessionsRevoked, {}),
    remove: useUserMutation((user: UserResponse) => usersApi.remove(user.id), copy.deleted, {}),
  };
};
