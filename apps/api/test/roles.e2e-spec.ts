import { HttpStatus } from '@nestjs/common';
import {
  ALL_PERMISSION_KEYS,
  SYSTEM_ROLE_KEYS,
  type CurrentUserResponse,
  type PermissionResponse,
  type RoleResponse,
} from '@nuvora/contracts';
import request from 'supertest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetDatabase,
  roleIdOf,
  type BrowserSession,
  type TestContext,
} from './support/harness.js';

describe('Roles & permissions (e2e)', () => {
  let ctx: TestContext;
  let ownerSession: BrowserSession;
  const http = () => request(ctx.app.getHttpServer());

  const as = (session: BrowserSession) => ({
    get: (path: string) =>
      http().get(path).set('Authorization', bearer(session)),
    patch: (path: string, body: object) =>
      http().patch(path).set('Authorization', bearer(session)).send(body),
  });

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    const owner = await createUser(ctx.prisma, {
      roleKey: 'owner',
      email: 'owner@nuvora.test',
    });
    ownerSession = await login(ctx.app, owner);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('GET /roles lists the system roles; the owner role holds every permission and is protected', async () => {
    const roles = (
      await as(ownerSession).get('/api/roles').expect(HttpStatus.OK)
    ).body as RoleResponse[];
    expect(roles.map((role) => role.key).sort()).toEqual(
      [...SYSTEM_ROLE_KEYS].sort(),
    );

    const ownerRole = roles.find((role) => role.key === 'owner');
    expect(ownerRole).toMatchObject({
      isProtected: true,
      isSystem: true,
      userCount: 1,
    });
    expect(ownerRole?.permissions).toHaveLength(ALL_PERMISSION_KEYS.length);
  });

  it('GET /roles/:id and GET /permissions', async () => {
    const roleId = await roleIdOf(ctx.prisma, 'order_manager');
    const role = (
      await as(ownerSession).get(`/api/roles/${roleId}`).expect(HttpStatus.OK)
    ).body as RoleResponse;
    expect(role.permissions).toContain('orders.confirm');

    const permissions = (
      await as(ownerSession).get('/api/permissions').expect(HttpStatus.OK)
    ).body as PermissionResponse[];
    expect(permissions).toHaveLength(ALL_PERMISSION_KEYS.length);
    expect(
      permissions.find((permission) => permission.key === 'users.write'),
    ).toMatchObject({
      group: 'users',
      description: expect.any(String),
    });
  });

  it('requires roles.read', async () => {
    const agent = await createUser(ctx.prisma, {
      roleKey: 'order_manager',
      email: 'agent@nuvora.test',
    });
    await as(await login(ctx.app, agent))
      .get('/api/roles')
      .expect(HttpStatus.FORBIDDEN);
  });

  it('grants and revokes permissions, effective immediately for signed-in users, and audits the change', async () => {
    const marketer = await createUser(ctx.prisma, {
      roleKey: 'marketing_manager',
      email: 'mkt@nuvora.test',
    });
    const marketerSession = await login(ctx.app, marketer);
    await as(marketerSession).get('/api/users').expect(HttpStatus.FORBIDDEN);

    const roleId = await roleIdOf(ctx.prisma, 'marketing_manager');
    const updated = (
      await as(ownerSession)
        .patch(`/api/roles/${roleId}/permissions`, {
          grant: ['users.read'],
          revoke: ['reviews.moderate'],
        })
        .expect(HttpStatus.OK)
    ).body as RoleResponse;
    expect(updated.permissions).toContain('users.read');
    expect(updated.permissions).not.toContain('reviews.moderate');

    await as(marketerSession).get('/api/users').expect(HttpStatus.OK);
    const me = (
      await as(marketerSession).get('/api/auth/me').expect(HttpStatus.OK)
    ).body as CurrentUserResponse;
    expect(me.permissions).not.toContain('reviews.moderate');

    await as(ownerSession)
      .patch(`/api/roles/${roleId}/permissions`, { revoke: ['users.read'] })
      .expect(HttpStatus.OK);
    await as(marketerSession).get('/api/users').expect(HttpStatus.FORBIDDEN);

    const audit = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'role.permissions_changed', entityId: roleId },
      orderBy: { id: 'asc' },
      select: { before: true, after: true },
    });
    expect(audit.after).toMatchObject({
      granted: ['users.read'],
      revoked: ['reviews.moderate'],
    });
  });

  it('protects the owner role', async () => {
    const ownerRoleId = await roleIdOf(ctx.prisma, 'owner');
    await as(ownerSession)
      .patch(`/api/roles/${ownerRoleId}/permissions`, {
        revoke: ['users.write'],
      })
      .expect(HttpStatus.FORBIDDEN);
  });

  it('rejects unknown permission keys', async () => {
    const roleId = await roleIdOf(ctx.prisma, 'order_manager');
    await as(ownerSession)
      .patch(`/api/roles/${roleId}/permissions`, {
        grant: ['orders.everything'],
      })
      .expect(HttpStatus.BAD_REQUEST);
  });

  describe('a non-owner role manager', () => {
    let adminSession: BrowserSession;

    beforeEach(async () => {
      const adminRoleId = await roleIdOf(ctx.prisma, 'administrator');
      await as(ownerSession)
        .patch(`/api/roles/${adminRoleId}/permissions`, {
          grant: ['roles.manage'],
        })
        .expect(HttpStatus.OK);
      const admin = await createUser(ctx.prisma, {
        roleKey: 'administrator',
        email: 'admin@nuvora.test',
      });
      adminSession = await login(ctx.app, admin);
    });

    it('cannot edit their own role (no self-escalation)', async () => {
      const adminRoleId = await roleIdOf(ctx.prisma, 'administrator');
      await as(adminSession)
        .patch(`/api/roles/${adminRoleId}/permissions`, {
          grant: ['integrations.manage'],
        })
        .expect(HttpStatus.FORBIDDEN);
    });

    it('cannot grant a permission they do not hold', async () => {
      const roleId = await roleIdOf(ctx.prisma, 'order_manager');
      await as(adminSession)
        .patch(`/api/roles/${roleId}/permissions`, {
          grant: ['integrations.manage'],
        })
        .expect(HttpStatus.FORBIDDEN);
    });

    it('can grant a permission they hold to a less privileged role', async () => {
      const roleId = await roleIdOf(ctx.prisma, 'order_manager');
      await as(adminSession)
        .patch(`/api/roles/${roleId}/permissions`, {
          grant: ['discounts.read'],
        })
        .expect(HttpStatus.OK);
    });
  });
});
