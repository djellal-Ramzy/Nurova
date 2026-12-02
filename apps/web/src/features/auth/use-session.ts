'use client';

import type { CurrentUserResponse, PermissionKey } from '@nuvora/contracts';
import { useSyncExternalStore } from 'react';
import { sessionStore, type SessionState } from './session/session-store';

export const useSession = (): SessionState =>
  useSyncExternalStore(sessionStore.subscribe, sessionStore.getSnapshot, sessionStore.getServerSnapshot);

/** The signed-in user. Only call below <AuthGate>, which renders nothing until a session exists. */
export const useCurrentUser = (): CurrentUserResponse => {
  const session = useSession();
  if (session.status !== 'authenticated') {
    throw new Error('useCurrentUser must be used inside an authenticated back-office route');
  }
  return session.user;
};

/**
 * UI-only permission check, used to hide controls a user cannot use.
 * The API enforces every permission itself; this never grants anything.
 */
export const hasPermission = (
  user: Pick<CurrentUserResponse, 'permissions'>,
  ...required: readonly PermissionKey[]
): boolean => required.every((permission) => user.permissions.includes(permission));

export const usePermission = (...required: readonly PermissionKey[]): boolean =>
  hasPermission(useCurrentUser(), ...required);
