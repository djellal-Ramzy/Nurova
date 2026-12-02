import { OWNER_ROLE_KEY, type CurrentUserResponse, type RoleResponse, type UserResponse } from '@nuvora/contracts';

/**
 * UI mirror of the API's privilege rules (apps/api/src/common/auth/access-policy.ts),
 * used only to avoid offering actions the API would refuse. The API decides.
 */
const actorDominates = (actor: CurrentUserResponse, roleKey: string, rolePermissions?: readonly string[]): boolean => {
  if (actor.role.key === OWNER_ROLE_KEY) return true;
  if (roleKey === OWNER_ROLE_KEY) return false;
  return !rolePermissions || rolePermissions.every((permission) => (actor.permissions as readonly string[]).includes(permission));
};

/** Roles the actor may hand out: never more than they hold themselves. */
export const assignableRoles = (roles: readonly RoleResponse[], actor: CurrentUserResponse): RoleResponse[] =>
  roles.filter((role) => actorDominates(actor, role.key, role.permissions));

export type UserCapabilities = {
  isSelf: boolean;
  canEdit: boolean;
  canChangeRole: boolean;
  canChangeStatus: boolean;
  canResetPassword: boolean;
  canRevokeSessions: boolean;
  canDelete: boolean;
};

const has = (actor: CurrentUserResponse, permission: CurrentUserResponse['permissions'][number]): boolean =>
  actor.permissions.includes(permission);

/** Which row actions to offer for `target`. Own-account changes go through "My account". */
export const userCapabilities = (actor: CurrentUserResponse, target: UserResponse): UserCapabilities => {
  const isSelf = actor.id === target.id;
  const manageable = actorDominates(actor, target.role.key);
  const onOthers = manageable && !isSelf;
  return {
    isSelf,
    canEdit: manageable && has(actor, 'users.write'),
    canChangeRole: onOthers && has(actor, 'users.assign_role'),
    canChangeStatus: onOthers && has(actor, 'users.manage_status'),
    canResetPassword: onOthers && has(actor, 'users.reset_password'),
    canRevokeSessions: manageable && has(actor, 'sessions.manage'),
    canDelete: onOthers && has(actor, 'users.delete'),
  };
};
