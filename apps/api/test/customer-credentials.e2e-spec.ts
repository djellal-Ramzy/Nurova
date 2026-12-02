import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { CustomerSessionsService } from '../src/modules/customer-auth/customer-sessions.service.js';
import { EmailDispatcherService } from '../src/modules/email/email-dispatcher.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

const EMAIL = 'amina@example.test';
const NEW_EMAIL = 'amina.new@example.test';
const PASSWORD = 'Sunlit-Courtyard-2026!';
const NEW_PASSWORD = 'Granite-Harbor-7781?';
const MAILS_PER_HOUR = 3;
const TWO_DEVICES = 2;

/** Forgotten password, password change, e-mail change and sessions of a customer. */
describe('Customer credentials (e2e)', () => {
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

  const createAccount = async (overrides: { verified?: boolean; password?: string | null; email?: string } = {}) => {
    const password = overrides.password === undefined ? PASSWORD : overrides.password;
    return ctx.prisma.customerAccount.create({
      data: {
        email: overrides.email ?? EMAIL,
        fullName: 'Amina Benali',
        locale: 'en',
        passwordHash: password === null ? null : await ctx.app.get(PasswordHasherService).hash(password),
        emailVerifiedAt: overrides.verified === false ? null : new Date(),
        onboardingCompletedAt: overrides.verified === false ? null : new Date(),
      },
    });
  };

  const signIn = async (password = PASSWORD): Promise<string> => {
    const response = await http().post('/api/customer/auth/login').send({ email: EMAIL, password }).expect(HttpStatus.OK);
    return `Bearer ${String(response.body.accessToken)}`;
  };

  const signInWith = (password: string) => signIn(password);
  const deliver = () => ctx.app.get(EmailDispatcherService).dispatchDue(new Date());
  const mailsTo = async (address: string) => {
    await deliver();
    return ctx.mail.to(address);
  };
  const tokenIn = async (address: string): Promise<string> => {
    const mails = await mailsTo(address);
    return new URL(ctx.mail.linkIn(mails.at(-1))).searchParams.get('token') ?? '';
  };
  const forgot = (email = EMAIL) => http().post('/api/customer/auth/password/forgot').send({ email });
  const reset = (token: string, newPassword = NEW_PASSWORD) =>
    http().post('/api/customer/auth/password/reset').send({ token, newPassword });
  const liveSessions = () => ctx.prisma.customerSession.count({ where: { revokedAt: null } });

  describe('forgotten password', () => {
    it('mails a reset link; the new password works, every session ends, a notice follows', async () => {
      await createAccount();
      await signIn();
      await forgot().expect(HttpStatus.ACCEPTED);
      const token = await tokenIn(EMAIL);
      ctx.mail.reset();

      await reset(token).expect(HttpStatus.NO_CONTENT);
      expect(await liveSessions()).toBe(0);
      expect((await mailsTo(EMAIL)).map((mail) => mail.tags[0])).toEqual(['password_reset']);
      await signIn(NEW_PASSWORD);
      await http().post('/api/customer/auth/login').send({ email: EMAIL, password: PASSWORD }).expect(HttpStatus.UNAUTHORIZED);
    });

    it('works once', async () => {
      await createAccount();
      await forgot().expect(HttpStatus.ACCEPTED);
      const token = await tokenIn(EMAIL);
      await reset(token).expect(HttpStatus.NO_CONTENT);
      await reset(token, 'Another-Strong-Pass-99').expect(HttpStatus.BAD_REQUEST);
    });

    it('verifies an unverified account, which proves the mailbox, and ends its sessions', async () => {
      const account = await createAccount({ verified: false });
      await ctx.app.get(CustomerSessionsService).create({ accountId: account.id, userAgent: null, ipAddress: null });
      await forgot().expect(HttpStatus.ACCEPTED);
      await reset(await tokenIn(EMAIL)).expect(HttpStatus.NO_CONTENT);

      const after = await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: account.id } });
      expect(after.emailVerifiedAt).toBeInstanceOf(Date);
      expect(await liveSessions()).toBe(0);
    });

    it('lets an account created with Google set a password', async () => {
      await createAccount({ password: null });
      await forgot().expect(HttpStatus.ACCEPTED);
      await reset(await tokenIn(EMAIL)).expect(HttpStatus.NO_CONTENT);
      await signIn(NEW_PASSWORD);
    });

    it('gives the same answer for an unknown address, and mails at most 3 links per hour', async () => {
      const unknown = await forgot('nobody@example.test').expect(HttpStatus.ACCEPTED);
      await createAccount();
      const known = await forgot().expect(HttpStatus.ACCEPTED);
      expect(unknown.body).toEqual(known.body);
      await forgot().expect(HttpStatus.ACCEPTED);
      await forgot().expect(HttpStatus.ACCEPTED);
      expect(await mailsTo(EMAIL)).toHaveLength(MAILS_PER_HOUR);
      expect(await mailsTo('nobody@example.test')).toHaveLength(0);
    });

    it('applies the password policy', async () => {
      await createAccount();
      await forgot().expect(HttpStatus.ACCEPTED);
      await reset(await tokenIn(EMAIL), 'short').expect(HttpStatus.BAD_REQUEST);
    });
  });

  describe('password change', () => {
    it('keeps this session, ends the others and sends a notice', async () => {
      await createAccount();
      await signIn();
      const current = await signIn();
      await http()
        .patch('/api/customer/me/password')
        .set('Authorization', current)
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(HttpStatus.NO_CONTENT);

      expect(await liveSessions()).toBe(1);
      await http().get('/api/customer/me').set('Authorization', current).expect(HttpStatus.OK);
      expect((await mailsTo(EMAIL)).map((mail) => mail.tags[0])).toEqual(['password_changed']);
    });

    it('requires the current password', async () => {
      await createAccount();
      await http()
        .patch('/api/customer/me/password')
        .set('Authorization', await signIn())
        .send({ currentPassword: 'Wrong-Pass-000', newPassword: NEW_PASSWORD })
        .expect(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('e-mail change', () => {
    const requestChange = (authorization: string, newEmail = NEW_EMAIL, password = PASSWORD) =>
      http().post('/api/customer/me/email').set('Authorization', authorization).send({ newEmail, password });

    it('applies only once the new address confirms it, then warns the old one and ends the sessions', async () => {
      const account = await createAccount();
      const authorization = await signIn();
      await requestChange(authorization).expect(HttpStatus.ACCEPTED);
      expect((await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: account.id } })).email).toBe(EMAIL);

      const token = await tokenIn(NEW_EMAIL);
      await http().post('/api/customer/auth/email/confirm').send({ token }).expect(HttpStatus.NO_CONTENT);
      expect((await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: account.id } })).email).toBe(NEW_EMAIL);
      expect((await mailsTo(EMAIL)).map((mail) => mail.tags[0])).toEqual(['email_changed']);
      expect(await liveSessions()).toBe(0);
    });

    it('kills a pending change when the password is reset or changed', async () => {
      await createAccount();
      await requestChange(await signIn()).expect(HttpStatus.ACCEPTED);
      const afterReset = await tokenIn(NEW_EMAIL);
      await forgot().expect(HttpStatus.ACCEPTED);
      await reset(await tokenIn(EMAIL)).expect(HttpStatus.NO_CONTENT);
      await http().post('/api/customer/auth/email/confirm').send({ token: afterReset }).expect(HttpStatus.BAD_REQUEST);

      await requestChange(await signInWith(NEW_PASSWORD), NEW_EMAIL, NEW_PASSWORD).expect(HttpStatus.ACCEPTED);
      const afterChange = await tokenIn(NEW_EMAIL);
      await http()
        .patch('/api/customer/me/password')
        .set('Authorization', await signInWith(NEW_PASSWORD))
        .send({ currentPassword: NEW_PASSWORD, newPassword: PASSWORD })
        .expect(HttpStatus.NO_CONTENT);
      await http().post('/api/customer/auth/email/confirm').send({ token: afterChange }).expect(HttpStatus.BAD_REQUEST);
    });

    it('refuses an address that already has an account', async () => {
      await createAccount();
      await createAccount({ email: NEW_EMAIL });
      await requestChange(await signIn()).expect(HttpStatus.CONFLICT);
    });

    it('requires the password', async () => {
      await createAccount();
      await http()
        .post('/api/customer/me/email')
        .set('Authorization', await signIn())
        .send({ newEmail: NEW_EMAIL, password: 'Wrong-Pass-000' })
        .expect(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('sessions', () => {
    it('lists my sessions and revokes one of them', async () => {
      await createAccount();
      await signIn();
      const current = await signIn();
      const response = await http().get('/api/customer/me/sessions').set('Authorization', current).expect(HttpStatus.OK);
      const sessions = response.body as Array<{ id: string; current: boolean }>;
      expect(sessions).toHaveLength(TWO_DEVICES);
      const other = sessions.find((session) => !session.current);
      await http().delete(`/api/customer/me/sessions/${other?.id ?? ''}`).set('Authorization', current).expect(HttpStatus.NO_CONTENT);
      expect(await liveSessions()).toBe(1);
    });

    it("cannot revoke another customer's session", async () => {
      const stranger = await createAccount({ email: 'stranger@example.test' });
      const theirs = await ctx.app.get(CustomerSessionsService).create({ accountId: stranger.id, userAgent: null, ipAddress: null });
      await createAccount();
      await http()
        .delete(`/api/customer/me/sessions/${theirs.sessionId}`)
        .set('Authorization', await signIn())
        .expect(HttpStatus.NOT_FOUND);
    });
  });
});
