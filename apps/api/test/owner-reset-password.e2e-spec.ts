import { HttpStatus } from '@nestjs/common';
import { resetOwnerPassword } from '@nuvora/database';
import request from 'supertest';
import { createTestApp, createUser, login, ownerPrisma, resetDatabase, type TestContext } from './support/harness.js';

const NEW_PASSWORD = 'Granite-Harbor-7781?';

/** `pnpm owner:reset-password`: the last-resort recovery of the owner account, from the server. */
describe('Owner password recovery command (e2e)', () => {
  let ctx: TestContext;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('sets the new password, ends every owner session and leaves a system audit row', async () => {
    const owner = await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });
    await login(ctx.app, owner);

    const result = await resetOwnerPassword(ownerPrisma(), { email: ' Owner@Nuvora.test ', newPassword: NEW_PASSWORD });
    expect(result).toEqual({ userId: owner.id, revokedSessions: 1 });

    expect(await ctx.prisma.session.count({ where: { userId: owner.id, revokedAt: null } })).toBe(0);
    const session = await ctx.prisma.session.findFirstOrThrow({ where: { userId: owner.id } });
    expect(session.revokedReason).toBe('password_reset');
    await http().post('/api/auth/login').send({ email: owner.email, password: NEW_PASSWORD }).expect(HttpStatus.OK);
    await http().post('/api/auth/login').send({ email: owner.email, password: owner.password }).expect(HttpStatus.UNAUTHORIZED);
    expect(
      await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'auth.password_reset', entityId: owner.id } }),
    ).toMatchObject({ actorId: null, actorType: 'system', outcome: 'success' });
  });

  it('refuses an account that is not an owner', async () => {
    const admin = await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' });
    await expect(resetOwnerPassword(ownerPrisma(), { email: admin.email, newPassword: NEW_PASSWORD })).rejects.toThrow('owner');
  });

  it('refuses an unknown or deleted address', async () => {
    await createUser(ctx.prisma, { roleKey: 'owner', email: 'gone@nuvora.test', deletedAt: new Date() });
    await expect(resetOwnerPassword(ownerPrisma(), { email: 'nobody@nuvora.test', newPassword: NEW_PASSWORD })).rejects.toThrow('owner');
    await expect(resetOwnerPassword(ownerPrisma(), { email: 'gone@nuvora.test', newPassword: NEW_PASSWORD })).rejects.toThrow('owner');
  });

  it('refuses a password the policy refuses', async () => {
    const owner = await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });
    await expect(resetOwnerPassword(ownerPrisma(), { email: owner.email, newPassword: 'short' })).rejects.toThrow('policy');
  });
});
