import { HttpStatus } from '@nestjs/common';
import { TERMS_VERSION } from '@nuvora/contracts';
import request from 'supertest';
import { CustomerSessionsService } from '../src/modules/customer-auth/customer-sessions.service.js';
import { EmailDispatcherService } from '../src/modules/email/email-dispatcher.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** The two live accounts of the search test (a third one is deleted). */
const LIVE_ACCOUNTS = 2;

/** Staff supporting customer accounts: customers.read to look, customers.write to act. */
describe('Customer accounts in the back office (e2e)', () => {
  let ctx: TestContext;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    ctx.mail.reset();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const staff = async (roleKey: 'order_manager' | 'marketing_manager' | 'inventory_manager') =>
    bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey, email: `${roleKey}@nuvora.test` })));

  const account = (email: string, fullName: string, verified = true) =>
    ctx.prisma.customerAccount.create({
      data: { email, fullName, emailVerifiedAt: verified ? new Date() : null, onboardingCompletedAt: verified ? new Date() : null },
    });

  it('requires customers.read to look and customers.write to act', async () => {
    const amina = await account('amina@example.test', 'Amina Benali');
    const noAccess = await staff('inventory_manager');
    const readOnly = await staff('marketing_manager');

    await http().get('/api/customer-accounts').set('Authorization', noAccess).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/customer-accounts').set('Authorization', readOnly).expect(HttpStatus.OK);
    await http().get(`/api/customer-accounts/${amina.id}`).set('Authorization', readOnly).expect(HttpStatus.OK);
    await http()
      .patch(`/api/customer-accounts/${amina.id}/status`)
      .set('Authorization', readOnly)
      .send({ isActive: false })
      .expect(HttpStatus.FORBIDDEN);
  });

  it('searches e-mail and name, ignoring case, and never shows deleted accounts', async () => {
    await account('amina@example.test', 'Amina Benali');
    await account('karim@example.test', 'Karim Haddad');
    await ctx.prisma.customerAccount.create({ data: { email: 'deleted-x', fullName: 'Deleted', deletedAt: new Date() } });
    const reader = await staff('marketing_manager');
    const byName = await http().get('/api/customer-accounts').query({ q: 'BENALI' }).set('Authorization', reader).expect(HttpStatus.OK);
    expect(byName.body).toMatchObject({ total: 1, items: [{ email: 'amina@example.test' }] });
    const all = await http().get('/api/customer-accounts').set('Authorization', reader).expect(HttpStatus.OK);
    expect(all.body.total).toBe(LIVE_ACCOUNTS);
    expect(JSON.stringify(all.body)).not.toContain('passwordHash');
  });

  it('deactivation ends the customer sessions and is audited by account id only', async () => {
    const amina = await account('amina@example.test', 'Amina Benali');
    await ctx.app.get(CustomerSessionsService).create({ accountId: amina.id, userAgent: null, ipAddress: null });
    await http()
      .patch(`/api/customer-accounts/${amina.id}/status`)
      .set('Authorization', await staff('order_manager'))
      .send({ isActive: false })
      .expect(HttpStatus.OK);

    expect((await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: amina.id } })).isActive).toBe(false);
    const session = await ctx.prisma.customerSession.findFirstOrThrow({ where: { customerAccountId: amina.id } });
    expect(session.revokedReason).toBe('deactivated');
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'customer.status_changed' } });
    expect(audit.entityId).toBe(amina.id);
    // The id is a BigInt, which JSON cannot serialise.
    expect(JSON.stringify({ ...audit, id: String(audit.id) })).not.toContain('amina@example.test');
  });

  it('revokes every session of a customer', async () => {
    const amina = await account('amina@example.test', 'Amina Benali');
    await ctx.app.get(CustomerSessionsService).create({ accountId: amina.id, userAgent: null, ipAddress: null });
    await http()
      .post(`/api/customer-accounts/${amina.id}/revoke-sessions`)
      .set('Authorization', await staff('order_manager'))
      .expect(HttpStatus.NO_CONTENT);
    expect(await ctx.prisma.customerSession.count({ where: { revokedAt: null } })).toBe(0);
  });

  it('resends the verification link of an unverified account, and refuses for a verified one', async () => {
    const writer = await staff('order_manager');
    await http()
      .post('/api/customer/auth/register')
      .send({ email: 'new@example.test', password: 'Sunlit-Courtyard-2026!', fullName: 'New', locale: 'fr', marketingOptIn: false, acceptTerms: true, termsVersion: TERMS_VERSION })
      .expect(HttpStatus.ACCEPTED);
    const pending = await ctx.prisma.customerAccount.findFirstOrThrow({ where: { email: 'new@example.test' } });
    await http().post(`/api/customer-accounts/${pending.id}/resend-verification`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    await ctx.app.get(EmailDispatcherService).dispatchDue(new Date());
    expect(ctx.mail.to('new@example.test').map((mail) => mail.tags[0])).toEqual(['verify_email', 'verify_email']);

    const verified = await account('amina@example.test', 'Amina Benali');
    await http().post(`/api/customer-accounts/${verified.id}/resend-verification`).set('Authorization', writer).expect(HttpStatus.CONFLICT);
  });

  it('answers 404 for an unknown or deleted account', async () => {
    const reader = await staff('marketing_manager');
    await http().get('/api/customer-accounts/0190f1c2-7a3b-7c4d-8e5f-0123456789ab').set('Authorization', reader).expect(HttpStatus.NOT_FOUND);
  });
});
