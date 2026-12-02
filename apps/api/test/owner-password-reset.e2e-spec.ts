import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { EmailDispatcherService } from '../src/modules/email/email-dispatcher.service.js';
import { createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const NEW_PASSWORD = 'Granite-Harbor-7781?';
const OWNER_EMAIL = 'owner@nuvora.test';
const LINKS_PER_HOUR = 3;

/** "Forgot password?" on the back-office login: only the owner receives a link; everyone else asks the owner. */
describe('Owner password reset by e-mail (e2e)', () => {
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

  const forgot = (email: string) => http().post('/api/auth/password/forgot').send({ email });
  const reset = (token: string, newPassword = NEW_PASSWORD) => http().post('/api/auth/password/reset').send({ token, newPassword });
  const mailsTo = async (address: string) => {
    await ctx.app.get(EmailDispatcherService).dispatchDue(new Date());
    return ctx.mail.to(address);
  };
  const tokenIn = async (address: string): Promise<string> => {
    const mails = await mailsTo(address);
    return new URL(ctx.mail.linkIn(mails.at(-1))).searchParams.get('token') ?? '';
  };

  it('mails the owner a link to the staff reset page (outside the sign-in gate)', async () => {
    await createUser(ctx.prisma, { roleKey: 'owner', email: OWNER_EMAIL });
    const response = await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    expect(response.body).toEqual({ status: 'check_your_email' });
    const [mail] = await mailsTo(OWNER_EMAIL);
    expect(ctx.mail.linkIn(mail)).toContain('/staff/reset-password?token=');
  });

  it('gives everyone else the same answer and no e-mail', async () => {
    const others = [
      await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' }),
      await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent@nuvora.test' }),
      await createUser(ctx.prisma, { roleKey: 'owner', email: 'inactive@nuvora.test', isActive: false }),
      await createUser(ctx.prisma, { roleKey: 'owner', email: 'gone@nuvora.test', deletedAt: new Date() }),
      await createUser(ctx.prisma, { roleKey: 'owner', email: 'totp@nuvora.test', totpEnabled: true }),
    ];
    const addresses = [...others.map((user) => user.email), 'nobody@nuvora.test'];
    const answers = await Promise.all(addresses.map(async (email) => (await forgot(email).expect(HttpStatus.ACCEPTED)).body));
    expect(answers.every((body) => JSON.stringify(body) === JSON.stringify({ status: 'check_your_email' }))).toBe(true);
    await ctx.app.get(EmailDispatcherService).dispatchDue(new Date());
    expect(ctx.mail.sent).toHaveLength(0);
  });

  it(`sends at most ${LINKS_PER_HOUR} links per hour`, async () => {
    await createUser(ctx.prisma, { roleKey: 'owner', email: OWNER_EMAIL });
    await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    expect(await mailsTo(OWNER_EMAIL)).toHaveLength(LINKS_PER_HOUR);
  });

  it('sets the password, ends every session, warns the owner and records it', async () => {
    const owner = await createUser(ctx.prisma, { roleKey: 'owner', email: OWNER_EMAIL });
    await login(ctx.app, owner);
    await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    const token = await tokenIn(OWNER_EMAIL);
    ctx.mail.reset();

    await reset(token).expect(HttpStatus.NO_CONTENT);
    expect(await ctx.prisma.session.count({ where: { userId: owner.id, revokedAt: null } })).toBe(0);
    expect((await ctx.prisma.session.findFirstOrThrow({ where: { userId: owner.id } })).revokedReason).toBe('password_reset');
    expect((await mailsTo(OWNER_EMAIL)).map((mail) => mail.tags[0])).toEqual(['password_reset']);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'auth.password_reset', entityId: owner.id } })).toBe(1);
    await http().post('/api/auth/login').send({ email: OWNER_EMAIL, password: NEW_PASSWORD }).expect(HttpStatus.OK);
  });

  it('works once', async () => {
    await createUser(ctx.prisma, { roleKey: 'owner', email: OWNER_EMAIL });
    await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    const token = await tokenIn(OWNER_EMAIL);
    await reset(token).expect(HttpStatus.NO_CONTENT);
    await reset(token, 'Another-Strong-Pass-99').expect(HttpStatus.BAD_REQUEST);
  });

  it('applies the password policy', async () => {
    await createUser(ctx.prisma, { roleKey: 'owner', email: OWNER_EMAIL });
    await forgot(OWNER_EMAIL).expect(HttpStatus.ACCEPTED);
    await reset(await tokenIn(OWNER_EMAIL), 'short').expect(HttpStatus.BAD_REQUEST);
  });
});
