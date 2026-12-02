import { PrivacyHasher } from '../src/common/security/privacy-hasher.js';
import { MaintenanceService } from '../src/modules/maintenance/maintenance.service.js';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Not an official code (1-58) and not used by other suites. */
const TEST_WILAYA_ID = 92;
const TEST_WILAYA = { id: TEST_WILAYA_ID, code: String(TEST_WILAYA_ID), nameFr: 'Test privacy', nameAr: 'اختبار' };
const MS_PER_DAY = 86_400_000;
const AGREED_RETENTION_DAYS = 90;
const SHORTER_RETENTION_DAYS = 30;
const LOOKUP_RETENTION_DAYS = 7;
const PHONE_SUFFIX_DIGITS = 2;

// A SHA-256 digest in hex: 64 lowercase hex characters. Matches "3f…" (64 chars); rejects "41.200.10.7" and shorter digests.
// https://regex101.com/?flavor=javascript&regex=%5E%5B0-9a-f%5D%7B64%7D%24&testString=41.200.10.7
const SHA256_HEX = /^[0-9a-f]{64}$/;

const daysAgo = (days: number, now: Date): Date => new Date(now.getTime() - days * MS_PER_DAY);

/** Client data on orders is kept as a keyed hash only, and only as long as the settings say. */
describe('Order privacy retention (e2e)', () => {
  let ctx: TestContext;
  let hasher: PrivacyHasher;
  let sequence = 0;

  beforeAll(async () => {
    ctx = await createTestApp();
    hasher = ctx.app.get(PrivacyHasher);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.orderLookupAttempt.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: TEST_WILAYA.id }, update: {}, create: TEST_WILAYA });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.orderLookupAttempt.deleteMany();
    await ctx.prisma.wilaya.deleteMany({ where: { id: TEST_WILAYA.id } });
    await ctx.app.close();
  });

  const orderPlaced = async (createdAt: Date) => {
    sequence += 1;
    const phoneE164 = `+2136660000${String(sequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`;
    const customer = await ctx.prisma.customer.create({ data: { fullName: 'Karim Saidi', phoneE164 } });
    return ctx.prisma.order.create({
      data: {
        orderNumber: `NV-PRIV-${customer.id}`,
        customerId: customer.id,
        shippingFullName: 'Karim Saidi',
        shippingPhoneE164: phoneE164,
        wilayaId: TEST_WILAYA.id,
        wilayaName: TEST_WILAYA.nameFr,
        subtotal: '0',
        total: '0',
        ipHash: hasher.ipHash('41.200.10.7'),
        userAgent: 'Mozilla/5.0 (Linux; Android 14)',
        createdAt,
      },
      select: { id: true },
    });
  };

  const clientDataOf = (id: string) => ctx.prisma.order.findUniqueOrThrow({ where: { id }, select: { ipHash: true, userAgent: true } });

  it('the configured key yields an opaque hash, never the address', () => {
    expect(hasher.isConfigured).toBe(true);
    expect(hasher.ipHash('41.200.10.7')).toMatch(SHA256_HEX);
  });

  it('clears IP hashes and user agents older than the retention (90 days by default)', async () => {
    const now = new Date();
    const old = await orderPlaced(daysAgo(AGREED_RETENTION_DAYS + 1, now));
    const recent = await orderPlaced(daysAgo(AGREED_RETENTION_DAYS - 1, now));

    const result = await ctx.app.get(MaintenanceService).purge(now);
    expect(result).toMatchObject({ ipHashesCleared: 1, userAgentsCleared: 1 });
    expect(await clientDataOf(old.id)).toEqual({ ipHash: null, userAgent: null });
    expect(await clientDataOf(recent.id)).toEqual({ ipHash: expect.any(String), userAgent: expect.any(String) });
  });

  it('follows the retention set in Admin Settings', async () => {
    await ctx.app.get(SettingsService).update('privacy', { ipHashRetentionDays: SHORTER_RETENTION_DAYS }, { actorId: null });
    const now = new Date();
    const order = await orderPlaced(daysAgo(SHORTER_RETENTION_DAYS + 1, now));
    await ctx.app.get(MaintenanceService).purge(now);
    expect(await clientDataOf(order.id)).toEqual({ ipHash: null, userAgent: expect.any(String) });
  });

  it('deletes tracking lookup attempts after 7 days', async () => {
    const now = new Date();
    await ctx.prisma.orderLookupAttempt.createMany({
      data: [
        { orderNumberHash: 'a', success: false, createdAt: daysAgo(LOOKUP_RETENTION_DAYS + 1, now) },
        { orderNumberHash: 'b', success: false, createdAt: daysAgo(1, now) },
      ],
    });
    expect((await ctx.app.get(MaintenanceService).purge(now)).lookupAttempts).toBe(1);
    expect(await ctx.prisma.orderLookupAttempt.count()).toBe(1);
  });
});
