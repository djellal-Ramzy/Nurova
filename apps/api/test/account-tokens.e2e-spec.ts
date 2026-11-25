import { createHash } from 'node:crypto';
import { AccountTokensService } from '../src/modules/account-tokens/account-tokens.service.js';
import { createTestApp, createUser, resetDatabase, type TestContext } from './support/harness.js';

const MS_PER_MINUTE = 60_000;
const TTL_MINUTES = 30;
const TTL_MS = TTL_MINUTES * MS_PER_MINUTE;
const MINUTES_PER_HOUR = 60;
const AN_HOUR_MS = MINUTES_PER_HOUR * MS_PER_MINUTE;
const VERIFICATIONS_SENT = 2;

/** Single-use, hashed, expiring tokens behind every e-mail link. */
describe('Account tokens (e2e)', () => {
  let ctx: TestContext;
  let tokens: AccountTokensService;
  let accountId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    tokens = ctx.app.get(AccountTokensService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    accountId = (
      await ctx.prisma.customerAccount.create({ data: { email: 'buyer@example.test', fullName: 'Buyer' }, select: { id: true } })
    ).id;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const consume = (raw: string, purpose: 'verify_email' | 'reset_password') =>
    ctx.prisma.$transaction((tx) => tokens.consume(raw, purpose, tx));

  it('is consumed once', async () => {
    const raw = await tokens.issue({ customerAccountId: accountId }, 'verify_email', TTL_MS);
    await expect(consume(raw, 'verify_email')).resolves.toEqual({
      subject: { customerAccountId: accountId },
      newEmail: null,
      pendingRegistration: null,
    });
    await expect(consume(raw, 'verify_email')).resolves.toBeNull();
  });

  it('is refused once expired', async () => {
    const raw = await tokens.issue({ customerAccountId: accountId }, 'reset_password', TTL_MS);
    await ctx.prisma.accountToken.updateMany({ data: { expiresAt: new Date(Date.now() - MS_PER_MINUTE) } });
    await expect(consume(raw, 'reset_password')).resolves.toBeNull();
  });

  it('is refused for another purpose', async () => {
    const raw = await tokens.issue({ customerAccountId: accountId }, 'verify_email', TTL_MS);
    await expect(consume(raw, 'reset_password')).resolves.toBeNull();
    await expect(consume(raw, 'verify_email')).resolves.not.toBeNull();
  });

  it('is superseded by a newer token of the same purpose', async () => {
    const older = await tokens.issue({ customerAccountId: accountId }, 'reset_password', TTL_MS);
    const newer = await tokens.issue({ customerAccountId: accountId }, 'reset_password', TTL_MS);
    await expect(consume(older, 'reset_password')).resolves.toBeNull();
    await expect(consume(newer, 'reset_password')).resolves.not.toBeNull();
  });

  it('stores only a SHA-256 hash of the token', async () => {
    const raw = await tokens.issue({ customerAccountId: accountId }, 'verify_email', TTL_MS);
    const rows = await ctx.prisma.accountToken.findMany();
    expect(JSON.stringify(rows)).not.toContain(raw);
    expect(rows[0]?.tokenHash).toBe(createHash('sha256').update(raw).digest('hex'));
  });

  it('carries the new address of an e-mail change', async () => {
    const raw = await tokens.issue({ customerAccountId: accountId }, 'change_email', TTL_MS, { newEmail: 'new@example.test' });
    const result = await ctx.prisma.$transaction((tx) => tokens.consume(raw, 'change_email', tx));
    expect(result?.newEmail).toBe('new@example.test');
  });

  it('works for a staff user (the owner resetting their password)', async () => {
    const owner = await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });
    const raw = await tokens.issue({ userId: owner.id }, 'reset_password', TTL_MS);
    await expect(consume(raw, 'reset_password')).resolves.toMatchObject({ subject: { userId: owner.id } });
  });

  it('counts the tokens recently issued to a subject', async () => {
    await tokens.issue({ customerAccountId: accountId }, 'verify_email', TTL_MS);
    await tokens.issue({ customerAccountId: accountId }, 'verify_email', TTL_MS);
    await tokens.issue({ customerAccountId: accountId }, 'reset_password', TTL_MS);
    const since = new Date(Date.now() - AN_HOUR_MS);
    await expect(tokens.recentIssuedCount({ customerAccountId: accountId }, 'verify_email', since)).resolves.toBe(VERIFICATIONS_SENT);
  });
});
