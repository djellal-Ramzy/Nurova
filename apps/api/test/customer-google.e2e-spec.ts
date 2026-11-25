import { HttpStatus } from '@nestjs/common';
import { TERMS_VERSION } from '@nuvora/contracts';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { CustomerSessionsService } from '../src/modules/customer-auth/customer-sessions.service.js';
import type { GoogleProfile } from '../src/modules/google/google-oidc.js';
import { EmailDispatcherService } from '../src/modules/email/email-dispatcher.service.js';
import { FakeGoogleOidc } from './support/fake-google-oidc.js';
import { createTestApp, parseSetCookies, resetDatabase, type TestContext } from './support/harness.js';

const EMAIL = 'amina@gmail.test';
const PASSWORD = 'Sunlit-Courtyard-2026!';
const WEB = 'http://localhost:3000';
const FLOW_COOKIE = 'nv_gflow';
const REFRESH_COOKIE = 'nv_crt';
const CSRF_COOKIE = 'nv_ccsrf';

const profile = (overrides: Partial<GoogleProfile> = {}): GoogleProfile => ({
  sub: 'google-sub-1',
  email: EMAIL,
  emailVerified: true,
  name: 'Amina Benali',
  ...overrides,
});

/** "Continue with Google" on the storefront. */
describe('Customer Google sign-in (e2e)', () => {
  let ctx: TestContext;
  let google: FakeGoogleOidc;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    google = new FakeGoogleOidc();
    ctx = await createTestApp({}, {}, { google });
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    ctx.mail.reset();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  /** Starts the flow, returns the flow cookie and the state Google would echo back. */
  const start = async (locale = 'ar') => {
    const response = await http().get('/api/customer/auth/google/start').query({ locale }).expect(HttpStatus.FOUND);
    const state = new URL(String(response.headers.location)).searchParams.get('state') ?? '';
    return { flowCookie: parseSetCookies(response).get(FLOW_COOKIE) ?? '', state };
  };

  const callback = (flowCookie: string, query: Record<string, string>) =>
    http().get('/api/customer/auth/google/callback').set('Cookie', [`${FLOW_COOKIE}=${flowCookie}`]).query(query);

  /** The whole round trip; returns where the browser lands and a usable access token. */
  const signInWithGoogle = async (googleProfile: GoogleProfile, code = 'code-1') => {
    google.willReturn(code, googleProfile);
    const { flowCookie, state } = await start();
    const response = await callback(flowCookie, { code, state }).expect(HttpStatus.FOUND);
    const cookies = parseSetCookies(response);
    const refreshed = await http()
      .post('/api/customer/auth/refresh')
      .set('Cookie', [`${REFRESH_COOKIE}=${cookies.get(REFRESH_COOKIE) ?? ''}`, `${CSRF_COOKIE}=${cookies.get(CSRF_COOKIE) ?? ''}`])
      .set('x-csrf-token', cookies.get(CSRF_COOKIE) ?? '');
    return {
      location: String(response.headers.location),
      authorization: `Bearer ${String(refreshed.body.accessToken)}`,
      refreshStatus: refreshed.status,
    };
  };

  const deliveredTags = async (address: string) => {
    await ctx.app.get(EmailDispatcherService).dispatchDue(new Date());
    return ctx.mail.to(address).map((mail) => mail.tags[0]);
  };

  it('sends the browser to Google with a PKCE challenge and a flow cookie limited to the callback', async () => {
    const response = await http().get('/api/customer/auth/google/start').query({ locale: 'fr' }).expect(HttpStatus.FOUND);
    expect(google.lastAuthorization?.codeChallenge).toBeTruthy();
    expect(google.lastAuthorization?.redirectUri).toBe('http://localhost:3001/api/customer/auth/google/callback');
    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/api/customer/auth/google');
  });

  it('creates a verified account without a password for a new Google account, then asks for the terms', async () => {
    const result = await signInWithGoogle(profile());
    expect(result.location).toBe(`${WEB}/ar/account/welcome`);
    expect(result.refreshStatus).toBe(HttpStatus.OK);
    const account = await ctx.prisma.customerAccount.findFirstOrThrow({ where: { email: EMAIL } });
    expect(account).toMatchObject({ passwordHash: null, fullName: 'Amina Benali', onboardingCompletedAt: null });
    expect(account.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it('signs the same Google account into the same customer account', async () => {
    await signInWithGoogle(profile(), 'code-1');
    await signInWithGoogle(profile(), 'code-2');
    expect(await ctx.prisma.customerAccount.count()).toBe(1);
    expect(await ctx.prisma.customerIdentity.count()).toBe(1);
  });

  it('links an existing verified account with the same address and tells its owner', async () => {
    const hash = await ctx.app.get(PasswordHasherService).hash(PASSWORD);
    const existing = await ctx.prisma.customerAccount.create({
      data: { email: EMAIL, fullName: 'Amina', passwordHash: hash, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() },
    });
    const result = await signInWithGoogle(profile());
    expect(result.location).toBe(`${WEB}/ar/account`);
    expect(await ctx.prisma.customerIdentity.findFirstOrThrow()).toMatchObject({ customerAccountId: existing.id });
    expect(await deliveredTags(EMAIL)).toContain('google_linked');
    expect((await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: existing.id } })).passwordHash).toBe(hash);
  });

  it('takes over an unverified account with that address: verified, password removed, sessions ended', async () => {
    const squatted = await ctx.prisma.customerAccount.create({
      data: { email: EMAIL, fullName: 'Squatter', passwordHash: await ctx.app.get(PasswordHasherService).hash(PASSWORD) },
    });
    await ctx.app.get(CustomerSessionsService).create({ accountId: squatted.id, userAgent: null, ipAddress: null });

    await signInWithGoogle(profile());
    const after = await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: squatted.id } });
    expect(after.passwordHash).toBeNull();
    expect(after.emailVerifiedAt).toBeInstanceOf(Date);
    expect(after.onboardingCompletedAt).toBeNull();
    const sessions = await ctx.prisma.customerSession.findMany({ where: { customerAccountId: squatted.id }, orderBy: { createdAt: 'asc' } });
    expect(sessions[0]?.revokedAt).toBeInstanceOf(Date);
  });

  it('refuses a Google address that Google itself has not verified', async () => {
    google.willReturn('code-1', profile({ emailVerified: false }));
    const { flowCookie, state } = await start();
    const response = await callback(flowCookie, { code: 'code-1', state }).expect(HttpStatus.FOUND);
    expect(response.headers.location).toBe(`${WEB}/ar/sign-in?error=google`);
    expect(await ctx.prisma.customerAccount.count()).toBe(0);
  });

  it('refuses a callback whose state is missing, altered or replayed, and creates nothing', async () => {
    google.willReturn('code-1', profile());
    const { flowCookie, state } = await start();
    const failed = `${WEB}/ar/sign-in?error=google`;

    expect((await http().get('/api/customer/auth/google/callback').query({ code: 'code-1', state })).headers.location).toBe(failed);
    expect((await callback(flowCookie, { code: 'code-1', state: `${state}x` })).headers.location).toBe(failed);
    expect((await callback(`${flowCookie}x`, { code: 'code-1', state })).headers.location).toBe(failed);
    expect(await ctx.prisma.customerAccount.count()).toBe(0);

    await callback(flowCookie, { code: 'code-1', state }).expect(HttpStatus.FOUND);
    expect((await callback(flowCookie, { code: 'code-1', state })).headers.location).toBe(failed);
    expect(await ctx.prisma.customerAccount.count()).toBe(1);
  });

  it('keeps a new Google account on the welcome screen until the terms are accepted', async () => {
    const { authorization } = await signInWithGoogle(profile());
    await http().get('/api/customer/me').set('Authorization', authorization).expect(HttpStatus.OK);
    const blocked = await http().get('/api/customer/me/addresses').set('Authorization', authorization).expect(HttpStatus.FORBIDDEN);
    expect(blocked.body.code).toBe('onboarding_required');

    await http()
      .post('/api/customer/me/onboarding')
      .set('Authorization', authorization)
      .send({ acceptTerms: true, termsVersion: TERMS_VERSION, marketingOptIn: true })
      .expect(HttpStatus.OK);
    await http().get('/api/customer/me/addresses').set('Authorization', authorization).expect(HttpStatus.OK);
    const consents = await ctx.prisma.accountConsent.findMany({ orderBy: { kind: 'asc' } });
    expect(consents).toMatchObject([
      { kind: 'marketing_email', granted: true, source: 'google_signup' },
      { kind: 'terms', granted: true, policyVersion: TERMS_VERSION, source: 'google_signup' },
    ]);
  });

  it('removes the Google link when the account is deleted', async () => {
    const { authorization } = await signInWithGoogle(profile());
    await http()
      .post('/api/customer/me/onboarding')
      .set('Authorization', authorization)
      .send({ acceptTerms: true, termsVersion: TERMS_VERSION, marketingOptIn: false })
      .expect(HttpStatus.OK);
    await http().delete('/api/customer/me').set('Authorization', authorization).send({}).expect(HttpStatus.NO_CONTENT);
    expect(await ctx.prisma.customerIdentity.count()).toBe(0);
  });
});

describe('Customer Google sign-in when Google is not configured (e2e)', () => {
  it('does not exist', async () => {
    const ctx = await createTestApp();
    await request(ctx.app.getHttpServer()).get('/api/customer/auth/google/start').expect(HttpStatus.NOT_FOUND);
    await ctx.app.close();
  });
});
