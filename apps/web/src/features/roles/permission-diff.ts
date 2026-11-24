import type { PermissionKey, UpdateRolePermissionsRequest } from '@nuvora/contracts';

/** The PATCH body that turns `saved` into `draft`; empty lists are left out. */
export const diffPermissions = (
  saved: readonly PermissionKey[],
  draft: ReadonlySet<PermissionKey>,
): UpdateRolePermissionsRequest => {
  const savedSet = new Set(saved);
  const grant = [...draft].filter((key) => !savedSet.has(key));
  const revoke = saved.filter((key) => !draft.has(key));
  return {
    ...(grant.length ? { grant } : {}),
    ...(revoke.length ? { revoke } : {}),
  };
};

export const changeCount = (change: UpdateRolePermissionsRequest): number =>
  (change.grant?.length ?? 0) + (change.revoke?.length ?? 0);
