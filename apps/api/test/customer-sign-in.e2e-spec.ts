import { HttpStatus } from '@nestjs/common';
import { AUTH_CSRF_HEADER, TERMS_VERSION } from '@nuvora/contracts';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { createTestApp, createUser, parseSetCookies, resetDatabase, type TestContext } from './support/harness.js';

const EMAIL = 'amina@example.test';
const PASSWORD = 'Sunlit-Courtyard-2026!';
const WRONG_PASSWORD = 'Wrong-Pass-000';
const CLIENT_IP = '203.0.113.60';
/** Production default (LOGIN_MAX_FAILURES). */
const LOGIN_MAX_FAILURES = 10;
const REFRESH_COOKIE = 'nv_crt';
const CSRF_COOKIE = 'nv_ccsrf';

type CustomerSession = { accessToken: string; refreshToken: string; csrfToken: string };

/** Customer sign-in: same protections as staff, separate sessions and lockout. */
describe('Customer sign-in (e2e)', () => {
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

  const createAccount = async (overrides: { verified?: boolean; isActive?: boolean; password?: string | null } = {}) => {
    const password = overrides.password === undefined ? PASSWORD : overrides.password;
    return ctx.prisma.customerAccount.create({
      data: {
        email: EMAIL,
        fullName: 'Amina Benali',
        passwordHash: password === null ? null : await ctx.app.get(PasswordHasherService).hash(password),
        emailVerifiedAt: overrides.verified === false ? null : new Date(),
        onboardingCompletedAt: new Date(),
        isActive: overrides.isActive ?? true,
      },
    });
  };

  const login = (password: string, email = EMAIL) =>
    http().post('/api/customer/auth/login').set('X-Forwarded-For', CLIENT_IP).send({ email, password });

  const sessionFrom = (response: request.Response): CustomerSession => {
    const cookies = parseSetCookies(response);
    return {
      accessToken: String(response.body.accessToken),
      refreshToken: cookies.get(REFRESH_COOKIE) ?? '',
      csrfToken: cookies.get(CSRF_COOKIE) ?? '',
    };
  };

  const withCookies = (test: request.Test, session: CustomerSession, csrfHeader = true): request.Test => {
    const cookied = test.set('Cookie', [`${REFRESH_COOKIE}=${session.refreshToken}`, `${CSRF_COOKIE}=${session.csrfToken}`]);
    return csrfHeader ? cookied.set(AUTH_CSRF_HEADER, session.csrfToken) : cookied;
  };

  const failTimes = async (count: number, send: () => request.Test): Promise<void> => {
    await Array.from({ length: count }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await send().expect(HttpStatus.UNAUTHORIZED);
    }, Promise.resolve());
  };

  it('signs in a verified customer', async () => {
    await createAccount();
    const response = await login(PASSWORD).expect(HttpStatus.OK);
    expect(response.body).toMatchObject({ tokenType: 'Bearer', customer: { email: EMAIL } });
    const session = sessionFrom(response);
    expect(session.refreshToken).toBeTruthy();
    await http().get('/api/customer/me').set('Authorization', `Bearer ${session.accessToken}`).expect(HttpStatus.OK);
  });

  it('accepts the address however it is written', async () => {
    await createAccount();
    await login(PASSWORD, '  Amina@Example.TEST ').expect(HttpStatus.OK);
  });

  it('refuses an unverified account, telling why only after a correct password', async () => {
    await createAccount({ verified: false });
    await login(WRONG_PASSWORD).expect(HttpStatus.UNAUTHORIZED);
    const response = await login(PASSWORD).expect(HttpStatus.FORBIDDEN);
    expect(response.body.code).toBe('email_not_verified');
    expect(await ctx.prisma.customerSession.count()).toBe(0);
  });

  it('tells a fresh sign-up to confirm the e-mail first, only after the password it chose', async () => {
    await http()
      .post('/api/customer/auth/register')
      .send({ email: EMAIL, password: PASSWORD, fullName: 'Amina', locale: 'ar', marketingOptIn: false, acceptTerms: true, termsVersion: TERMS_VERSION })
      .expect(HttpStatus.ACCEPTED);
    await login(WRONG_PASSWORD).expect(HttpStatus.UNAUTHORIZED);
    expect((await login(PASSWORD).expect(HttpStatus.FORBIDDEN)).body.code).toBe('email_not_verified');
  });

  it('gives the same answer for an unknown address and a wrong password', async () => {
    await createAccount();
    const unknown = await login(PASSWORD, 'nobody@example.test').expect(HttpStatus.UNAUTHORIZED);
    const wrong = await login(WRONG_PASSWORD).expect(HttpStatus.UNAUTHORIZED);
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it('refuses a password sign-in to an account created with Google only', async () => {
    await createAccount({ password: null });
    await login(PASSWORD).expect(HttpStatus.UNAUTHORIZED);
  });

  it('refuses a deactivated account', async () => {
    await createAccount({ isActive: false });
    await login(PASSWORD).expect(HttpStatus.UNAUTHORIZED);
  });

  it(`locks the client out after ${LOGIN_MAX_FAILURES} failures`, async () => {
    await createAccount();
    await failTimes(LOGIN_MAX_FAILURES, () => login(WRONG_PASSWORD));
    await login(PASSWORD).expect(HttpStatus.TOO_MANY_REQUESTS);
  });

  it('keeps customer and staff lockouts apart for the same address', async () => {
    await createAccount();
    await createUser(ctx.prisma, { roleKey: 'order_manager', email: EMAIL });
    const staffLogin = () =>
      http().post('/api/auth/login').set('X-Forwarded-For', CLIENT_IP).send({ email: EMAIL, password: WRONG_PASSWORD });
    await failTimes(LOGIN_MAX_FAILURES, staffLogin);
    await login(PASSWORD).expect(HttpStatus.OK);
  });

  it('rotates the refresh token and revokes the session when an old one is replayed', async () => {
    await createAccount();
    const first = sessionFrom(await login(PASSWORD).expect(HttpStatus.OK));
    const rotated = await withCookies(http().post('/api/customer/auth/refresh'), first).expect(HttpStatus.OK);
    expect(sessionFrom(rotated).refreshToken).not.toBe(first.refreshToken);

    await withCookies(http().post('/api/customer/auth/refresh'), first).expect(HttpStatus.UNAUTHORIZED);
    const session = await ctx.prisma.customerSession.findFirstOrThrow();
    expect(session.revokedReason).toBe('reuse_detected');
  });

  it('requires the CSRF header to refresh or sign out', async () => {
    await createAccount();
    const session = sessionFrom(await login(PASSWORD).expect(HttpStatus.OK));
    await withCookies(http().post('/api/customer/auth/refresh'), session, false).expect(HttpStatus.FORBIDDEN);
    await withCookies(http().post('/api/customer/auth/logout'), session, false).expect(HttpStatus.FORBIDDEN);
  });

  it('signs out: the session is revoked and the cookies cleared', async () => {
    await createAccount();
    const session = sessionFrom(await login(PASSWORD).expect(HttpStatus.OK));
    const response = await withCookies(http().post('/api/customer/auth/logout'), session).expect(HttpStatus.NO_CONTENT);
    expect(parseSetCookies(response).get(REFRESH_COOKIE)).toBe('');
    expect((await ctx.prisma.customerSession.findFirstOrThrow()).revokedReason).toBe('logout');
    await http().get('/api/customer/me').set('Authorization', `Bearer ${session.accessToken}`).expect(HttpStatus.UNAUTHORIZED);
  });

  it('signs out everywhere', async () => {
    await createAccount();
    const one = sessionFrom(await login(PASSWORD).expect(HttpStatus.OK));
    sessionFrom(await login(PASSWORD).expect(HttpStatus.OK));
    await http()
      .post('/api/customer/auth/logout-all')
      .set('Authorization', `Bearer ${one.accessToken}`)
      .expect(HttpStatus.NO_CONTENT);
    expect(await ctx.prisma.customerSession.count({ where: { revokedAt: null } })).toBe(0);
  });
});
