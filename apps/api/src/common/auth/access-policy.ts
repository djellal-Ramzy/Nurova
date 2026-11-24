import { OWNER_ROLE_KEY, type PermissionKey } from '@nuvora/contracts';
import type { AuthenticatedUser } from './authenticated-user.js';

export type RoleWithPermissions = {
  key: string;
  permissions: readonly PermissionKey[];
};

/**
 * Privilege-escalation rule used everywhere a user or role is managed:
 * an actor may only act on a role whose permissions are a subset of their
 * own. The owner role can only be handled by an owner.
 *
 * Consequences: nobody can hand out a permission they do not hold, nobody
 * can manage an account more privileged than theirs, and an administrator
 * cannot touch owners.
 */
export const actorDominatesRole = (
  actor: AuthenticatedUser,
  role: RoleWithPermissions,
): boolean => {
  if (actor.isOwner) return true;
  if (role.key === OWNER_ROLE_KEY) return false;
  return role.permissions.every((permission) =>
    actor.permissions.has(permission),
  );
};

export const missingPermissions = (
  actor: AuthenticatedUser,
  required: readonly PermissionKey[],
): PermissionKey[] =>
  required.filter((permission) => !actor.permissions.has(permission));
