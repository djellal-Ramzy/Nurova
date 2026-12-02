import { EmailDispatcherService } from '../src/modules/email/email-dispatcher.service.js';
import { EmailService } from '../src/modules/email/email.service.js';
import { createTestApp, ownerPrisma, type TestContext } from './support/harness.js';

const ADDRESS = 'reader@example.test';
const LINK = 'http://localhost:3000/ar/account/verify?token=secret-token-123';
const MS_PER_MINUTE = 60_000;
/** Far enough ahead that every backoff (max 60 min) is due. */
const LATER_MINUTES = 120;
const LATER_MS = LATER_MINUTES * MS_PER_MINUTE;
const MAX_ATTEMPTS = 5;

/** The outbox: send* only queues, the dispatcher delivers, retries and gives up. */
describe('E-mail outbox (e2e)', () => {
  let ctx: TestContext;
  let email: EmailService;
  let dispatcher: EmailDispatcherService;

  beforeAll(async () => {
    ctx = await createTestApp();
    email = ctx.app.get(EmailService);
    dispatcher = ctx.app.get(EmailDispatcherService);
  });

  beforeEach(async () => {
    await ownerPrisma().$executeRawUnsafe(`DELETE FROM notification_messages WHERE channel = 'email'`);
    ctx.mail.reset();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const onlyRow = async () => ctx.prisma.notificationMessage.findFirstOrThrow({ where: { channel: 'email' } });
  const runAt = (offsetMs: number) => dispatcher.dispatchDue(new Date(Date.now() + offsetMs));

  it('delivers in the order the messages were scheduled', async () => {
    // Queued in reverse: the row stored first is scheduled last.
    await email.sendVerification({ email: ADDRESS, locale: 'fr' }, `${LINK}-second`);
    await email.sendVerification({ email: ADDRESS, locale: 'fr' }, `${LINK}-first`);
    const [storedFirst, storedSecond] = await ctx.prisma.notificationMessage.findMany({ where: { channel: 'email' }, orderBy: { createdAt: 'asc' } });
    const base = new Date();
    await ctx.prisma.notificationMessage.update({ where: { id: storedFirst.id }, data: { scheduledAt: new Date(base.getTime() + MS_PER_MINUTE) } });
    await ctx.prisma.notificationMessage.update({ where: { id: storedSecond.id }, data: { scheduledAt: base } });

    await runAt(LATER_MS);
    expect(ctx.mail.sent.map((sent) => ctx.mail.linkIn(sent))).toEqual([`${LINK}-first`, `${LINK}-second`]);
  });

  it('queues without sending', async () => {
    await email.sendVerification({ email: ADDRESS, locale: 'fr' }, LINK);
    expect(ctx.mail.sent).toHaveLength(0);
    expect(await onlyRow()).toMatchObject({ status: 'queued', recipient: ADDRESS, locale: 'fr', category: 'security' });
  });

  it('sends due messages and records the provider id', async () => {
    await email.sendVerification({ email: ADDRESS, locale: 'en' }, LINK);
    await expect(runAt(0)).resolves.toEqual({ sent: 1, retried: 0, dead: 0 });

    expect(ctx.mail.linkIn(ctx.mail.to(ADDRESS)[0])).toBe(LINK);
    const row = await onlyRow();
    expect(row.status).toBe('sent');
    expect(row.sentAt).toBeInstanceOf(Date);
    expect(row.providerMessageId).toBe('memory-1');
  });

  it('keeps no trace of the link once the message is sent', async () => {
    await email.sendPasswordReset({ email: ADDRESS, locale: 'ar' }, LINK);
    await runAt(0);
    const row = await onlyRow();
    expect(row.renderedBody).toBe('');
    expect(JSON.stringify(row)).not.toContain('secret-token-123');
  });

  it('retries a retryable failure later', async () => {
    ctx.mail.failNext(1, true);
    await email.sendVerification({ email: ADDRESS, locale: 'ar' }, LINK);
    await expect(runAt(0)).resolves.toEqual({ sent: 0, retried: 1, dead: 0 });

    const row = await onlyRow();
    expect(row).toMatchObject({ status: 'queued', attemptCount: 1 });
    expect(row.nextAttemptAt?.getTime()).toBeGreaterThan(Date.now());
    await expect(runAt(0)).resolves.toEqual({ sent: 0, retried: 0, dead: 0 });
  });

  it('delivers a verification queued during a provider outage on a later round', async () => {
    ctx.mail.failNext(1, true);
    await email.sendVerification({ email: ADDRESS, locale: 'ar' }, LINK);
    await runAt(0);
    await expect(runAt(LATER_MS)).resolves.toEqual({ sent: 1, retried: 0, dead: 0 });
    expect(ctx.mail.to(ADDRESS)).toHaveLength(1);
  });

  it(`gives up after ${MAX_ATTEMPTS} attempts`, async () => {
    ctx.mail.failNext(MAX_ATTEMPTS, true);
    await email.sendVerification({ email: ADDRESS, locale: 'ar' }, LINK);
    await Array.from({ length: MAX_ATTEMPTS }).reduce<Promise<void>>(async (previous, _, round) => {
      await previous;
      await runAt(round * LATER_MS);
    }, Promise.resolve());

    const row = await onlyRow();
    expect(row).toMatchObject({ status: 'dead', attemptCount: MAX_ATTEMPTS });
    expect(row.lastError).toContain('simulated');
    expect(row.renderedBody).toBe('');
  });

  it('gives up at once on a failure that cannot succeed later', async () => {
    ctx.mail.failNext(1, false);
    await email.sendVerification({ email: ADDRESS, locale: 'ar' }, LINK);
    await expect(runAt(0)).resolves.toEqual({ sent: 0, retried: 0, dead: 1 });
    expect((await onlyRow()).status).toBe('dead');
  });

  it('files security notices and account notices under their categories', async () => {
    await email.sendSecurityNotice({ email: ADDRESS, locale: 'en' }, 'password_changed');
    await email.sendAccountNotice({ email: ADDRESS, locale: 'en' }, 'welcome');
    const rows = await ctx.prisma.notificationMessage.findMany({
      where: { channel: 'email' },
      orderBy: { createdAt: 'asc' },
      select: { eventKey: true, category: true },
    });
    expect(rows).toEqual([
      { eventKey: 'email.password_changed', category: 'security' },
      { eventKey: 'email.welcome', category: 'transactional' },
    ]);
  });
});
