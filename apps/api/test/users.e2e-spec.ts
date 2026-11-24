import { HttpStatus } from '@nestjs/common';
import type { PaginatedResponse, UserResponse } from '@nuvora/contracts';
import request from 'supertest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  roleIdOf,
  type BrowserSession,
  type TestContext,
  type TestUser,
} from './support/harness.js';
import { resetDatabase } from './support/harness.js';

const NEW_USER_PASSWORD = 'Quiet-Meadow-4410#';
const RESET_PASSWORD = 'Copper-Kettle-9031$';
const PAGE_SIZE = 2;
const EXPECTED_ACTIVE_USERS = 3;

describe('Users (e2e)', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let ownerSession: BrowserSession;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    owner = await createUser(ctx.prisma, {
      roleKey: 'owner',
      email: 'owner@nuvora.test',
    });
    ownerSession = await login(ctx.app, owner);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const as = (session: BrowserSession) => ({
    get: (path: string) =>
      http().get(path).set('Authorization', bearer(session)),
    post: (path: string, body: object) =>
      http().post(path).set('Authorization', bearer(session)).send(body),
    patch: (path: string, body: object) =>
      http().patch(path).set('Authorization', bearer(session)).send(body),
    delete: (path: string) =>
      http().delete(path).set('Authorization', bearer(session)),
  });

  describe('POST /users', () => {
    it('creates a user with a normalised e-mail, never returns credentials, and audits it', async () => {
      const roleId = await roleIdOf(ctx.prisma, 'order_manager');
      const response = await as(ownerSession)
        .post('/api/users', {
          email: '  New.Agent@Nuvora.TEST',
          fullName: 'Yacine Haddad',
          roleId,
          password: NEW_USER_PASSWORD,
        })
        .expect(HttpStatus.CREATED);

      const created = response.body as UserResponse;
      expect(created).toMatchObject({
        email: 'new.agent@nuvora.test',
        role: { key: 'order_manager' },
        isActive: true,
      });
      ['passwordHash', 'totpSecret', 'password'].forEach((field) =>
        expect(created).not.toHaveProperty(field),
      );

      const stored = await ctx.prisma.user.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(stored.passwordHash.startsWith('$argon2id$')).toBe(true);
      await login(ctx.app, {
        email: 'new.agent@nuvora.test',
        password: NEW_USER_PASSWORD,
      });

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'user.created', entityId: created.id },
        select: { actorId: true, after: true },
      });
      expect(audit.actorId).toBe(owner.id);
      expect(JSON.stringify(audit.after)).not.toContain(NEW_USER_PASSWORD);
    });

    it('rejects a duplicate e-mail regardless of case', async () => {
      const roleId = await roleIdOf(ctx.prisma, 'order_manager');
      await as(ownerSession)
        .post('/api/users', {
          email: 'OWNER@nuvora.test',
          fullName: 'Dup',
          roleId,
          password: NEW_USER_PASSWORD,
        })
        .expect(HttpStatus.CONFLICT);
    });

    it('enforces the password policy', async () => {
      const roleId = await roleIdOf(ctx.prisma, 'order_manager');
      const response = await as(ownerSession)
        .post('/api/users', {
          email: 'weak@nuvora.test',
          fullName: 'Weak',
          roleId,
          password: 'password',
        })
        .expect(HttpStatus.BAD_REQUEST);
      expect((response.body as { code: string }).code).toBe('password_policy');
    });

    it('is forbidden without users.write', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const roleId = await roleIdOf(ctx.prisma, 'order_manager');
      await as(await login(ctx.app, agent))
        .post('/api/users', {
          email: 'x@nuvora.test',
          fullName: 'X',
          roleId,
          password: NEW_USER_PASSWORD,
        })
        .expect(HttpStatus.FORBIDDEN);
    });

    it('prevents an administrator from creating an owner (privilege escalation)', async () => {
      const admin = await createUser(ctx.prisma, {
        roleKey: 'administrator',
        email: 'admin@nuvora.test',
      });
      const ownerRoleId = await roleIdOf(ctx.prisma, 'owner');
      await as(await login(ctx.app, admin))
        .post('/api/users', {
          email: 'evil@nuvora.test',
          fullName: 'Evil',
          roleId: ownerRoleId,
          password: NEW_USER_PASSWORD,
        })
        .expect(HttpStatus.FORBIDDEN);
      expect(
        await ctx.prisma.user.count({ where: { email: 'evil@nuvora.test' } }),
      ).toBe(0);
    });
  });

  describe('GET /users', () => {
    it('paginates, filters, and hides soft-deleted users', async () => {
      await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'a@nuvora.test',
      });
      await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'b@nuvora.test',
        isActive: false,
      });
      await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'gone@nuvora.test',
        deletedAt: new Date(),
      });

      const firstPage = (
        await as(ownerSession)
          .get(`/api/users?page=1&pageSize=${PAGE_SIZE}`)
          .expect(HttpStatus.OK)
      ).body as PaginatedResponse<UserResponse>;
      expect(firstPage.meta).toEqual({
        page: 1,
        pageSize: PAGE_SIZE,
        totalItems: EXPECTED_ACTIVE_USERS,
        totalPages: PAGE_SIZE,
      });
      expect(firstPage.items).toHaveLength(PAGE_SIZE);

      const inactive = (
        await as(ownerSession)
          .get('/api/users?isActive=false')
          .expect(HttpStatus.OK)
      ).body as PaginatedResponse<UserResponse>;
      expect(inactive.items.map((user) => user.email)).toEqual([
        'b@nuvora.test',
      ]);

      const searched = (
        await as(ownerSession)
          .get('/api/users?search=A@NUVORA')
          .expect(HttpStatus.OK)
      ).body as PaginatedResponse<UserResponse>;
      expect(searched.items.map((user) => user.email)).toEqual([
        'a@nuvora.test',
      ]);

      const serialized = JSON.stringify(firstPage);
      ['passwordHash', 'totpSecret', 'gone@nuvora.test'].forEach((value) =>
        expect(serialized).not.toContain(value),
      );
    });

    it('returns 404 for a deleted user and 400 for a malformed id', async () => {
      const gone = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'gone@nuvora.test',
        deletedAt: new Date(),
      });
      await as(ownerSession)
        .get(`/api/users/${gone.id}`)
        .expect(HttpStatus.NOT_FOUND);
      await as(ownerSession)
        .get('/api/users/not-a-uuid')
        .expect(HttpStatus.BAD_REQUEST);
    });
  });

  describe('PATCH /users/:id', () => {
    it('updates profile fields and revokes sessions when the e-mail changes', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const agentSession = await login(ctx.app, agent);

      const updated = (
        await as(ownerSession)
          .patch(`/api/users/${agent.id}`, {
            email: 'Renamed@Nuvora.test',
            fullName: 'Renamed Agent',
            locale: 'ar',
          })
          .expect(HttpStatus.OK)
      ).body as UserResponse;
      expect(updated).toMatchObject({
        email: 'renamed@nuvora.test',
        fullName: 'Renamed Agent',
        locale: 'ar',
      });
      await as(agentSession)
        .get('/api/auth/me')
        .expect(HttpStatus.UNAUTHORIZED);

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'user.updated', entityId: agent.id },
        select: { before: true, after: true },
      });
      expect(audit.before).toMatchObject({ email: 'agent@nuvora.test' });
      expect(audit.after).toMatchObject({ email: 'renamed@nuvora.test' });
    });

    it('rejects an e-mail already used by someone else', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      await as(ownerSession)
        .patch(`/api/users/${agent.id}`, { email: 'owner@nuvora.test' })
        .expect(HttpStatus.CONFLICT);
    });

    it('prevents an administrator from editing an owner', async () => {
      const admin = await createUser(ctx.prisma, {
        roleKey: 'administrator',
        email: 'admin@nuvora.test',
      });
      await as(await login(ctx.app, admin))
        .patch(`/api/users/${owner.id}`, { fullName: 'Hijacked' })
        .expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('PATCH /users/:id/status', () => {
    it('deactivation blocks sign-in and revokes sessions; reactivation restores sign-in', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const agentSession = await login(ctx.app, agent);

      await as(ownerSession)
        .patch(`/api/users/${agent.id}/status`, { isActive: false })
        .expect(HttpStatus.OK);
      await as(agentSession)
        .get('/api/auth/me')
        .expect(HttpStatus.UNAUTHORIZED);
      await http()
        .post('/api/auth/login')
        .send({ email: agent.email, password: agent.password })
        .expect(HttpStatus.UNAUTHORIZED);

      await as(ownerSession)
        .patch(`/api/users/${agent.id}/status`, { isActive: true })
        .expect(HttpStatus.OK);
      await login(ctx.app, agent);

      const actions = await ctx.prisma.auditLog.findMany({
        where: {
          entityId: agent.id,
          action: { in: ['user.deactivated', 'user.activated'] },
        },
        orderBy: { id: 'asc' },
        select: { action: true },
      });
      expect(actions.map(({ action }) => action)).toEqual([
        'user.deactivated',
        'user.activated',
      ]);
    });

    it('forbids changing your own status', async () => {
      await as(ownerSession)
        .patch(`/api/users/${owner.id}/status`, { isActive: false })
        .expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('PATCH /users/:id/role', () => {
    it('assigns a role; the new permissions apply on the next request without re-login', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const agentSession = await login(ctx.app, agent);
      await as(agentSession).get('/api/users').expect(HttpStatus.FORBIDDEN);

      const adminRoleId = await roleIdOf(ctx.prisma, 'administrator');
      await as(ownerSession)
        .patch(`/api/users/${agent.id}/role`, { roleId: adminRoleId })
        .expect(HttpStatus.OK);
      await as(agentSession).get('/api/users').expect(HttpStatus.OK);

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'user.role_changed', entityId: agent.id },
        select: { before: true, after: true },
      });
      expect(audit.before).toMatchObject({ roleKey: 'order_manager' });
      expect(audit.after).toMatchObject({ roleKey: 'administrator' });
    });

    it('forbids changing your own role', async () => {
      const admin = await createUser(ctx.prisma, {
        roleKey: 'administrator',
        email: 'admin@nuvora.test',
      });
      const ownerRoleId = await roleIdOf(ctx.prisma, 'owner');
      await as(await login(ctx.app, admin))
        .patch(`/api/users/${admin.id}/role`, { roleId: ownerRoleId })
        .expect(HttpStatus.FORBIDDEN);
    });

    it('forbids an administrator from promoting anyone to owner or demoting an owner', async () => {
      const admin = await createUser(ctx.prisma, {
        roleKey: 'administrator',
        email: 'admin@nuvora.test',
      });
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const adminSession = await login(ctx.app, admin);
      const ownerRoleId = await roleIdOf(ctx.prisma, 'owner');
      const orderRoleId = await roleIdOf(ctx.prisma, 'order_manager');

      await as(adminSession)
        .patch(`/api/users/${agent.id}/role`, { roleId: ownerRoleId })
        .expect(HttpStatus.FORBIDDEN);
      await as(adminSession)
        .patch(`/api/users/${owner.id}/role`, { roleId: orderRoleId })
        .expect(HttpStatus.FORBIDDEN);
    });

    it('rejects an unknown role id', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      await as(ownerSession)
        .patch(`/api/users/${agent.id}/role`, {
          roleId: '0190f1c2-7a3b-7c4d-8e5f-0123456789ab',
        })
        .expect(HttpStatus.BAD_REQUEST);
    });
  });

  describe('last active owner protection', () => {
    it('never lets two owners demote each other into zero owners', async () => {
      const secondOwner = await createUser(ctx.prisma, {
        roleKey: 'owner',
        email: 'owner2@nuvora.test',
      });
      const secondSession = await login(ctx.app, secondOwner);
      const adminRoleId = await roleIdOf(ctx.prisma, 'administrator');

      const responses = await Promise.all([
        as(ownerSession).patch(`/api/users/${secondOwner.id}/role`, {
          roleId: adminRoleId,
        }),
        as(secondSession).patch(`/api/users/${owner.id}/role`, {
          roleId: adminRoleId,
        }),
      ]);
      const statuses = responses.map((response) => response.status);
      expect(
        statuses.filter((status) => status === HttpStatus.OK),
      ).toHaveLength(1);
      expect([HttpStatus.FORBIDDEN, HttpStatus.CONFLICT]).toContain(
        statuses.find((status) => status !== HttpStatus.OK),
      );

      const activeOwners = await ctx.prisma.user.count({
        where: { isActive: true, deletedAt: null, role: { key: 'owner' } },
      });
      expect(activeOwners).toBe(1);
    });

    it('allows removing an owner while another active owner remains', async () => {
      const secondOwner = await createUser(ctx.prisma, {
        roleKey: 'owner',
        email: 'owner2@nuvora.test',
      });
      await as(ownerSession)
        .delete(`/api/users/${secondOwner.id}`)
        .expect(HttpStatus.NO_CONTENT);
    });
  });

  describe('PATCH /users/:id/password', () => {
    it('sets a new password, revokes all sessions of the target and audits without the secret', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const agentSession = await login(ctx.app, agent);

      await as(ownerSession)
        .patch(`/api/users/${agent.id}/password`, {
          newPassword: RESET_PASSWORD,
        })
        .expect(HttpStatus.NO_CONTENT);
      await as(agentSession)
        .get('/api/auth/me')
        .expect(HttpStatus.UNAUTHORIZED);
      await login(ctx.app, { email: agent.email, password: RESET_PASSWORD });

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'user.password_reset' },
        select: { before: true, after: true },
      });
      expect(JSON.stringify(audit)).not.toContain(RESET_PASSWORD);
    });

    it('cannot be used on yourself', async () => {
      await as(ownerSession)
        .patch(`/api/users/${owner.id}/password`, {
          newPassword: RESET_PASSWORD,
        })
        .expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('DELETE /users/:id', () => {
    it('soft-deletes: row kept, sign-in impossible, sessions revoked', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const agentSession = await login(ctx.app, agent);

      await as(ownerSession)
        .delete(`/api/users/${agent.id}`)
        .expect(HttpStatus.NO_CONTENT);

      const row = await ctx.prisma.user.findUniqueOrThrow({
        where: { id: agent.id },
      });
      expect(row.deletedAt).not.toBeNull();
      expect(row.isActive).toBe(false);
      await as(agentSession)
        .get('/api/auth/me')
        .expect(HttpStatus.UNAUTHORIZED);
      await http()
        .post('/api/auth/login')
        .send({ email: agent.email, password: agent.password })
        .expect(HttpStatus.UNAUTHORIZED);
      await as(ownerSession)
        .get(`/api/users/${agent.id}`)
        .expect(HttpStatus.NOT_FOUND);
    });

    it('forbids deleting yourself', async () => {
      await as(ownerSession)
        .delete(`/api/users/${owner.id}`)
        .expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('DELETE /users/:id/sessions', () => {
    it('lets a session manager sign a user out everywhere', async () => {
      const agent = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const agentSession = await login(ctx.app, agent);
      await as(ownerSession)
        .delete(`/api/users/${agent.id}/sessions`)
        .expect(HttpStatus.NO_CONTENT);
      await as(agentSession)
        .get('/api/auth/me')
        .expect(HttpStatus.UNAUTHORIZED);
    });
  });
});
