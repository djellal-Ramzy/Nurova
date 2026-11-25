import { HttpStatus } from '@nestjs/common';
import { TERMS_VERSION } from '@nuvora/contracts';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { EmailDispatcherService } from '../src/modules/email/email-dispatcher.service.js';
import { createTestApp, parseSetCookies, resetDatabase, type TestContext } from './support/harness.js';

const EMAIL = 'amina@example.test';
const PASSWORD = 'Sunlit-Courtyard-2026!';
const OTHER_PASSWORD = 'Granite-Harbor-7781?';
const RESEND_LIMIT = 3;
const OWNER_IP = '198.51.100.7';
const ATTACKER_IP = '203.0.113.66';

type Registration = {
  email: string;
  password: string;
  fullName: string;
  locale: string;
  marketingOptIn: boolean;
  acceptTerms: boolean;
  termsVersion: string;
  phone?: string;
};

const registration = (overrides: Partial<Registration> = {}): Registration => ({
  email: EMAIL,
  password: PASSWORD,
  fullName: 'Amina Benali',
  locale: 'ar',
  marketingOptIn: true,
  acceptTerms: true,
  termsVersion: TERMS_VERSION,
  ...overrides,
});

/** Sign-up with e-mail verification: nothing becomes an account until the link is clicked. */
describe('Customer registration (e2e)', () => {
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

  const register = (overrides: Partial<Registration> = {}, clientIp = OWNER_IP) =>
    http().post('/api/customer/auth/register').set('X-Forwarded-For', clientIp).send(registration(overrides));
  const deliver = () => ctx.app.get(EmailDispatcherService).dispatchDue(new Date());
  const mailsTo = async (address: string) => {
    await deliver();
    return ctx.mail.to(address);
  };
  const tokenFrom = (link: string): string => new URL(link).searchParams.get('token') ?? '';
  const latestToken = async (address: string): Promise<string> => {
    const mails = await mailsTo(address);
    return tokenFrom(ctx.mail.linkIn(mails.at(-1)));
  };
  /** Confirming needs the password chosen at sign-up: it proves who chose it. */
  const verify = (token: string, password = PASSWORD) => http().post('/api/customer/auth/verify-email').send({ token, password });
  const passwordOf = async (email: string, password: string): Promise<boolean> => {
    const account = await ctx.prisma.customerAccount.findFirstOrThrow({ where: { email, deletedAt: null } });
    return account.passwordHash !== null && ctx.app.get(PasswordHasherService).verify(account.passwordHash, password);
  };

  it('answers 202 and mails a verification link in the chosen language', async () => {
    const response = await register({ locale: 'fr' }).expect(HttpStatus.ACCEPTED);
    const [mail] = await mailsTo(EMAIL);
    expect(ctx.mail.linkIn(mail)).toContain('/fr/account/verify?token=');
    expect(response.body).toEqual({ status: 'check_your_email' });
  });

  it('gives the same answer for an address that already has an account, and warns its owner instead', async () => {
    await register().expect(HttpStatus.ACCEPTED);
    await verify(await latestToken(EMAIL)).expect(HttpStatus.OK);
    await deliver(); // the welcome e-mail
    ctx.mail.reset();

    const response = await register({ password: OTHER_PASSWORD }).expect(HttpStatus.ACCEPTED);
    expect(response.body).toEqual({ status: 'check_your_email' });
    const [notice] = await mailsTo(EMAIL);
    expect(notice?.tags).toEqual(['registration_attempt']);
    expect(notice?.text).not.toContain('token=');
    expect(await passwordOf(EMAIL, PASSWORD)).toBe(true);
  });

  it('binds each password to its own link: someone registering an address first cannot keep the account', async () => {
    await register({ password: OTHER_PASSWORD, fullName: 'Squatter' }).expect(HttpStatus.ACCEPTED);
    const squatterToken = await latestToken(EMAIL);
    await register().expect(HttpStatus.ACCEPTED);
    const ownerToken = await latestToken(EMAIL);

    await verify(squatterToken, OTHER_PASSWORD).expect(HttpStatus.BAD_REQUEST);
    await verify(ownerToken).expect(HttpStatus.OK);
    expect(await passwordOf(EMAIL, PASSWORD)).toBe(true);
    expect(await passwordOf(EMAIL, OTHER_PASSWORD)).toBe(false);
    const account = await ctx.prisma.customerAccount.findFirstOrThrow({ where: { email: EMAIL } });
    expect(account.fullName).toBe('Amina Benali');
  });

  it('refuses the newest link when it carries a sign-up made by someone else, and sets no password', async () => {
    await register().expect(HttpStatus.ACCEPTED);
    await register({ password: OTHER_PASSWORD, fullName: 'Squatter' }, ATTACKER_IP).expect(HttpStatus.ACCEPTED);
    const newest = await latestToken(EMAIL);

    const refused = await verify(newest, PASSWORD).expect(HttpStatus.BAD_REQUEST);
    expect(refused.body.code).toBe('verification_password_mismatch');
    expect((await ctx.prisma.customerAccount.findFirstOrThrow({ where: { email: EMAIL } })).emailVerifiedAt).toBeNull();

    await register().expect(HttpStatus.ACCEPTED);
    await verify(await latestToken(EMAIL)).expect(HttpStatus.OK);
    expect(await passwordOf(EMAIL, PASSWORD)).toBe(true);
  });

  it('lets the owner retry a mistyped password: a refused attempt does not burn the link', async () => {
    await register().expect(HttpStatus.ACCEPTED);
    const token = await latestToken(EMAIL);
    await verify(token, 'Mistyped-Password-1!').expect(HttpStatus.BAD_REQUEST);
    await verify(token).expect(HttpStatus.OK);
  });

  it('still mails the owner when someone else has used up their own limit for this address', async () => {
    await register({}, ATTACKER_IP).expect(HttpStatus.ACCEPTED);
    await register({}, ATTACKER_IP).expect(HttpStatus.ACCEPTED);
    await register({}, ATTACKER_IP).expect(HttpStatus.ACCEPTED);
    await register({}, ATTACKER_IP).expect(HttpStatus.ACCEPTED);
    expect(await mailsTo(EMAIL)).toHaveLength(RESEND_LIMIT);

    await register().expect(HttpStatus.ACCEPTED);
    expect(await mailsTo(EMAIL)).toHaveLength(RESEND_LIMIT + 1);
  });

  it('treats differently written forms of one address as one account', async () => {
    await register({ email: '  Amina@Example.TEST ' }).expect(HttpStatus.ACCEPTED);
    await register({ email: 'amina@example.test' }).expect(HttpStatus.ACCEPTED);
    expect(await ctx.prisma.customerAccount.count()).toBe(1);
    expect((await ctx.prisma.customerAccount.findFirstOrThrow()).email).toBe(EMAIL);
  });

  it('requires accepting the current terms', async () => {
    await register({ acceptTerms: false }).expect(HttpStatus.BAD_REQUEST);
    await register({ termsVersion: 'outdated' }).expect(HttpStatus.BAD_REQUEST);
    expect(await ctx.prisma.customerAccount.count()).toBe(0);
  });

  it('applies the password policy', async () => {
    await register({ password: 'short' }).expect(HttpStatus.BAD_REQUEST);
  });

  it('accepts only a valid Algerian phone number, stored in +213 form', async () => {
    await register({ phone: '12345' }).expect(HttpStatus.BAD_REQUEST);
    await register({ phone: '0555 12 34 56' }).expect(HttpStatus.ACCEPTED);
    await verify(await latestToken(EMAIL)).expect(HttpStatus.OK);
    expect((await ctx.prisma.customerAccount.findFirstOrThrow()).phoneE164).toBe('+213555123456');
  });

  it('records consent only once the address is verified', async () => {
    await register({ marketingOptIn: true }).expect(HttpStatus.ACCEPTED);
    expect(await ctx.prisma.accountConsent.count()).toBe(0);

    await verify(await latestToken(EMAIL)).expect(HttpStatus.OK);
    const consents = await ctx.prisma.accountConsent.findMany({ orderBy: { kind: 'asc' } });
    expect(consents).toMatchObject([
      { kind: 'marketing_email', granted: true, source: 'signup' },
      { kind: 'terms', granted: true, policyVersion: TERMS_VERSION, source: 'signup' },
    ]);
  });

  it('signs the customer in on verification and queues the welcome e-mail', async () => {
    await register().expect(HttpStatus.ACCEPTED);
    const response = await verify(await latestToken(EMAIL)).expect(HttpStatus.OK);

    expect(response.body).toMatchObject({ tokenType: 'Bearer', customer: { email: EMAIL, emailVerified: true } });
    expect(parseSetCookies(response).get('nv_crt')).toBeTruthy();
    await http().get('/api/customer/me').set('Authorization', `Bearer ${String(response.body.accessToken)}`).expect(HttpStatus.OK);
    const mails = await mailsTo(EMAIL);
    expect(mails.map((mail) => mail.tags[0])).toContain('welcome');
  });

  it('refuses an unknown or already used link', async () => {
    await verify('not-a-real-token').expect(HttpStatus.BAD_REQUEST);
    await register().expect(HttpStatus.ACCEPTED);
    const token = await latestToken(EMAIL);
    await verify(token).expect(HttpStatus.OK);
    await verify(token).expect(HttpStatus.BAD_REQUEST);
  });

  it(`resends at most ${RESEND_LIMIT} links per hour, always with the same answer`, async () => {
    await register().expect(HttpStatus.ACCEPTED);
    const resend = () =>
      http().post('/api/customer/auth/verify-email/resend').set('X-Forwarded-For', OWNER_IP).send({ email: EMAIL }).expect(HttpStatus.ACCEPTED);
    await resend();
    await resend();
    await resend();
    expect(await mailsTo(EMAIL)).toHaveLength(RESEND_LIMIT);
  });

  it('answers a resend for an unknown address exactly like for a known one', async () => {
    const response = await http()
      .post('/api/customer/auth/verify-email/resend')
      .send({ email: 'nobody@example.test' })
      .expect(HttpStatus.ACCEPTED);
    expect(response.body).toEqual({ status: 'check_your_email' });
    expect(await mailsTo('nobody@example.test')).toHaveLength(0);
  });
});
