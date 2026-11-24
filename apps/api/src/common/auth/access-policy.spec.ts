import { ALL_PERMISSION_KEYS, type PermissionKey } from '@nuvora/contracts';
import { actorDominatesRole, missingPermissions } from './access-policy.js';
import type { AuthenticatedUser } from './authenticated-user.js';

const actorWith = (
  permissions: readonly PermissionKey[],
  roleKey = 'administrator',
): AuthenticatedUser => ({
  id: 'actor',
  email: 'actor@nuvora.test',
  fullName: 'Actor',
  sessionId: 'session',
  role: { id: 'role', key: roleKey, name: roleKey },
  isOwner: roleKey === 'owner',
  permissions: new Set(permissions),
});

describe('actorDominatesRole', () => {
  it('lets an owner manage any role, including owner', () => {
    const owner = actorWith(ALL_PERMISSION_KEYS, 'owner');
    expect(
      actorDominatesRole(owner, {
        key: 'owner',
        permissions: ALL_PERMISSION_KEYS,
      }),
    ).toBe(true);
  });

  it('never lets a non-owner manage the owner role, even with every permission', () => {
    const admin = actorWith(ALL_PERMISSION_KEYS);
    expect(actorDominatesRole(admin, { key: 'owner', permissions: [] })).toBe(
      false,
    );
  });

  it('allows a role whose permissions are a subset of the actor’s', () => {
    const actor = actorWith(['orders.read', 'orders.write', 'users.read']);
    expect(
      actorDominatesRole(actor, {
        key: 'order_manager',
        permissions: ['orders.read', 'orders.write'],
      }),
    ).toBe(true);
  });

  it('refuses a role holding a single permission the actor lacks', () => {
    const actor = actorWith(['orders.read']);
    expect(
      actorDominatesRole(actor, {
        key: 'order_manager',
        permissions: ['orders.read', 'payouts.reconcile'],
      }),
    ).toBe(false);
  });
});

describe('missingPermissions', () => {
  it('lists exactly the permissions not held', () => {
    const actor = actorWith(['users.read']);
    expect(
      missingPermissions(actor, ['users.read', 'users.write', 'roles.manage']),
    ).toEqual(['users.write', 'roles.manage']);
  });
});
