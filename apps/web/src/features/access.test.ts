import type { CurrentUserResponse, PermissionKey, RoleResponse, UserResponse } from '@nuvora/contracts';
import { describe, expect, test } from 'vitest';
import { describeUserAgent } from './account/user-agent';
import { plannedNavFor } from './admin/navigation';
import { changeCount, diffPermissions } from './roles/permission-diff';
import { assignableRoles, userCapabilities } from './users/access';

const TIMESTAMP = '2026-11-01T10:00:00.000Z';

const role = (key: string, permissions: PermissionKey[] = []): RoleResponse => ({
  id: `role-${key}`,
  key,
  name: key,
  isSystem: true,
  isProtected: key === 'owner',
  permissions,
  userCount: 1,
  createdAt: TIMESTAMP,
  updatedAt: TIMESTAMP,
});

const user = (id: string, roleKey: string): UserResponse => ({
  id,
  email: `${id}@nuvora.test`,
  fullName: `User ${id}`,
  phone: null,
  locale: 'fr',
  isActive: true,
  totpEnabled: false,
  lastLoginAt: null,
  createdAt: TIMESTAMP,
  updatedAt: TIMESTAMP,
  role: { id: `role-${roleKey}`, key: roleKey, name: roleKey },
});

const actor = (roleKey: string, permissions: PermissionKey[]): CurrentUserResponse => ({
  ...user('actor', roleKey),
  permissions,
  sessionId: 'session-1',
});

const ADMIN_PERMISSIONS: PermissionKey[] = [
  'users.read',
  'users.write',
  'users.manage_status',
  'users.assign_role',
  'users.reset_password',
  'users.delete',
  'sessions.manage',
  'orders.read',
];

describe('userCapabilities', () => {
  test('an administrator manages other non-owner users', () => {
    const can = userCapabilities(actor('administrator', ADMIN_PERMISSIONS), user('u2', 'order_manager'));
    expect(can).toMatchObject({ canEdit: true, canChangeRole: true, canChangeStatus: true, canDelete: true });
  });

  test('nobody but an owner manages an owner', () => {
    const can = userCapabilities(actor('administrator', ADMIN_PERMISSIONS), user('u3', 'owner'));
    expect(Object.values(can).filter(Boolean)).toEqual([]);
  });

  test('own account: profile edits only, never role, status, password reset or deletion', () => {
    const self = actor('administrator', ADMIN_PERMISSIONS);
    const can = userCapabilities(self, { ...user('actor', 'administrator') });
    expect(can).toMatchObject({ isSelf: true, canEdit: true, canChangeRole: false, canChangeStatus: false, canDelete: false });
  });

  test('without the permission the action is not offered', () => {
    const can = userCapabilities(actor('order_manager', ['users.read']), user('u2', 'marketing_manager'));
    expect(can.canEdit).toBe(false);
    expect(can.canDelete).toBe(false);
  });
});

describe('assignableRoles', () => {
  test('only roles whose permissions the actor holds, and never the owner role for non-owners', () => {
    const roles = [role('owner'), role('order_manager', ['orders.read']), role('marketing_manager', ['marketing.read'])];
    const keys = assignableRoles(roles, actor('administrator', ADMIN_PERMISSIONS)).map((entry) => entry.key);
    expect(keys).toEqual(['order_manager']);
  });

  test('an owner may assign every role', () => {
    const roles = [role('owner'), role('marketing_manager', ['marketing.read'])];
    expect(assignableRoles(roles, actor('owner', []))).toHaveLength(roles.length);
  });
});

describe('diffPermissions', () => {
  test('computes grant and revoke lists and omits empty ones', () => {
    const change = diffPermissions(['orders.read', 'orders.write'], new Set<PermissionKey>(['orders.read', 'orders.export']));
    expect(change).toEqual({ grant: ['orders.export'], revoke: ['orders.write'] });
    expect(changeCount(change)).toBe((change.grant?.length ?? 0) + (change.revoke?.length ?? 0));
    expect(changeCount({ grant: ['orders.export'] })).toBe(1);
    expect(diffPermissions(['orders.read'], new Set<PermissionKey>(['orders.read']))).toEqual({});
  });
});

describe('plannedNavFor', () => {
  test('shows a planned module to holders of one of its reserved permissions', () => {
    const visible = plannedNavFor(['payouts.read']);
    expect(visible).toContain('payments');
    // Orders are live screens now, never a planned entry.
    expect(plannedNavFor(['orders.read'])).not.toContain('orders');
    expect(visible).not.toContain('marketing');
    // Modules that reserve no permission are visible to everyone.
    expect(visible).toContain('notifications');
  });
});

describe('describeUserAgent', () => {
  test.each([
    {
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0',
      expected: { browser: 'Edge', os: 'Windows' },
    },
    {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      expected: { browser: 'Safari', os: 'iOS' },
    },
    { ua: 'curl/8.4.0', expected: null },
    { ua: null, expected: null },
  ])('$ua', ({ ua, expected }) => {
    expect(describeUserAgent(ua)).toEqual(expected);
  });
});
