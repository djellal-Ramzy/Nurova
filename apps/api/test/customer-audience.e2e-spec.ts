import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { CustomerAccessTokenService } from '../src/modules/customer-auth/customer-access-token.service.js';
import { CustomerSessionsService } from '../src/modules/customer-auth/customer-sessions.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Staff and customers are two audiences: neither token opens the other's routes. */
describe('Customer audience (e2e)', () => {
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

  /** A verified customer with a live session, as the sign-in flow (Task 7) will produce. */
  const signedInCustomer = async (overrides: { isActive?: boolean; emailVerifiedAt?: Date | null } = {}) => {
    const account = await ctx.prisma.customerAccount.create({
      data: {
        email: 'buyer@example.test',
        fullName: 'Amina Buyer',
        emailVerifiedAt: overrides.emailVerifiedAt === undefined ? new Date() : overrides.emailVerifiedAt,
        onboardingCompletedAt: new Date(),
        isActive: overrides.isActive ?? true,
      },
    });
    const session = await ctx.app.get(CustomerSessionsService).create({ accountId: account.id, userAgent: null, ipAddress: null });
    const token = await ctx.app.get(CustomerAccessTokenService).sign(account.id, session.sessionId);
    return { account, session, authorization: `Bearer ${token}` };
  };

  it('serves the profile to a signed-in customer', async () => {
    const { account, authorization } = await signedInCustomer();
    const response = await http().get('/api/customer/me').set('Authorization', authorization).expect(HttpStatus.OK);
    expect(response.body).toMatchObject({ id: account.id, email: 'buyer@example.test', fullName: 'Amina Buyer', emailVerified: true });
    expect(JSON.stringify(response.body)).not.toContain('password');
  });

  it('refuses a staff token on a customer route', async () => {
    const owner = await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });
    const staff = await login(ctx.app, owner);
    await http().get('/api/customer/me').set('Authorization', bearer(staff)).expect(HttpStatus.UNAUTHORIZED);
  });

  it('refuses a customer token on a staff route', async () => {
    const { authorization } = await signedInCustomer();
    await http().get('/api/users').set('Authorization', authorization).expect(HttpStatus.UNAUTHORIZED);
    await http().get('/api/auth/me').set('Authorization', authorization).expect(HttpStatus.UNAUTHORIZED);
  });

  it('refuses a request without a token', async () => {
    await http().get('/api/customer/me').expect(HttpStatus.UNAUTHORIZED);
  });

  it('refuses the token of a revoked session', async () => {
    const { account, authorization } = await signedInCustomer();
    await ctx.app.get(CustomerSessionsService).revokeAllForAccount(account.id, { reason: 'logout_all' });
    await http().get('/api/customer/me').set('Authorization', authorization).expect(HttpStatus.UNAUTHORIZED);
  });

  it('refuses a deactivated account', async () => {
    const { authorization } = await signedInCustomer({ isActive: false });
    await http().get('/api/customer/me').set('Authorization', authorization).expect(HttpStatus.UNAUTHORIZED);
  });

  it('refuses an account whose e-mail is not verified', async () => {
    const { authorization } = await signedInCustomer({ emailVerifiedAt: null });
    await http().get('/api/customer/me').set('Authorization', authorization).expect(HttpStatus.UNAUTHORIZED);
  });
});
