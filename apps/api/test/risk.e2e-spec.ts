import { RISK_RULE_KEYS } from '@nuvora/contracts';
import { RiskService, type RiskInput } from '../src/modules/risk/risk.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

const TEST_WILAYA_ID = 95;
const LONGER_ADDRESS = 20;
const TEST_WILAYA = { id: TEST_WILAYA_ID, code: String(TEST_WILAYA_ID), nameFr: 'Test risque', nameAr: 'مخاطر' };
const PHONE = '+213555440011';
const OTHER_PHONE = '+213555440022';
const IP_HASH = 'iphash-risk-test';
const TOTAL = '4300.00';
const EDITED_WEIGHT = 35;
const BURST_PHONE_ORDERS = 3;
const BURST_IP_ORDERS = 5;
const MS_PER_HOUR = 3_600_000;
const OLDER_THAN_WINDOW_HOURS = 30;
const DAYS_AHEAD_MS = 86_400_000;
const TWO_DAYS_MS = 2 * DAYS_AHEAD_MS;
const REFUSALS = 2;

const input = (overrides: Partial<RiskInput> = {}): RiskInput => ({
  phoneE164: PHONE,
  fullName: 'Amina Benali',
  addressLine: 'Cité 200 logements, bloc B',
  deliveryMode: 'home',
  total: TOTAL,
  ipHash: IP_HASH,
  ...overrides,
});

/** The risk engine against real data: seeded rules, customer history, watchlist, recent orders. */
describe('Risk scoring (e2e)', () => {
  let ctx: TestContext;
  let risk: RiskService;
  let sequence = 0;

  beforeAll(async () => {
    ctx = await createTestApp();
    risk = ctx.app.get(RiskService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.watchlistEntry.deleteMany();
    await ctx.prisma.riskRule.deleteMany();
    await risk.seedDefaults();
    await ctx.prisma.wilaya.upsert({ where: { id: TEST_WILAYA.id }, update: {}, create: TEST_WILAYA });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.watchlistEntry.deleteMany();
    await ctx.prisma.riskRule.deleteMany();
    await risk.seedDefaults();
    await ctx.prisma.wilaya.deleteMany({ where: { id: TEST_WILAYA.id } });
    await ctx.app.close();
  });

  const customerWith = (phoneE164: string, profile: Record<string, unknown> = {}) =>
    ctx.prisma.customer.upsert({ where: { phoneE164 }, update: {}, create: { phoneE164, fullName: 'Amina Benali', riskProfile: { create: profile } } });

  /** Orders one after the other: parallel upserts of the same customer would race. */
  const orders = (count: number, overrides: Parameters<typeof order>[0] = {}) =>
    Array.from({ length: count }).reduce<Promise<unknown>>((previous) => previous.then(() => order(overrides)), Promise.resolve());

  const order = async (overrides: { phoneE164?: string; ipHash?: string | null; status?: string; createdAt?: Date } = {}) => {
    sequence += 1;
    const phoneE164 = overrides.phoneE164 ?? PHONE;
    const customer = await customerWith(phoneE164);
    return ctx.prisma.order.create({
      data: {
        orderNumber: `NV-RISK-${sequence}`,
        customerId: customer.id,
        shippingFullName: 'Amina Benali',
        shippingPhoneE164: phoneE164,
        wilayaId: TEST_WILAYA.id,
        wilayaName: TEST_WILAYA.nameFr,
        subtotal: TOTAL,
        total: TOTAL,
        codAmount: TOTAL,
        ipHash: overrides.ipHash === undefined ? IP_HASH : overrides.ipHash,
        status: overrides.status ?? 'awaiting_confirmation',
        createdAt: overrides.createdAt ?? new Date(),
      },
    });
  };

  it('seeds every default rule once and never overwrites a staff edit', async () => {
    expect(await ctx.prisma.riskRule.count()).toBe(RISK_RULE_KEYS.length);
    await ctx.prisma.riskRule.update({ where: { key: 'burst_orders' }, data: { weight: EDITED_WEIGHT } });
    expect(await risk.seedDefaults()).toBe(0);
    expect((await ctx.prisma.riskRule.findUniqueOrThrow({ where: { key: 'burst_orders' } })).weight).toBe(EDITED_WEIGHT);
  });

  it('a new phone with a clean order is low risk', async () => {
    expect(await risk.assess(input())).toMatchObject({ score: 0, level: 'low', reasons: [], hold: null });
  });

  it('loads history and the watchlist; lifted or expired entries do not count', async () => {
    await customerWith(PHONE, { refusedOrders: REFUSALS });
    await ctx.prisma.watchlistEntry.create({ data: { phoneE164: PHONE, reason: 'lifted', expiresAt: new Date(Date.now() + DAYS_AHEAD_MS), liftedAt: new Date(), severity: 'block_cod' } });
    await ctx.prisma.watchlistEntry.create({ data: { phoneE164: PHONE, reason: 'old', createdAt: new Date(Date.now() - TWO_DAYS_MS), expiresAt: new Date(Date.now() - DAYS_AHEAD_MS), severity: 'block_cod' } });
    const refused = await risk.assess(input());
    expect(refused.reasons.map((reason) => reason.key)).toEqual(['repeated_refusals']);

    await ctx.prisma.watchlistEntry.create({ data: { phoneE164: PHONE, reason: 'watch', expiresAt: new Date(Date.now() + DAYS_AHEAD_MS) } });
    await ctx.prisma.watchlistEntry.create({ data: { phoneE164: PHONE, reason: 'refused 4 parcels', expiresAt: new Date(Date.now() + DAYS_AHEAD_MS), severity: 'block_cod' } });
    const watched = await risk.assess(input());
    expect(watched).toMatchObject({ level: 'high', hold: 'block_cod' });
    expect(watched.reasons.find((reason) => reason.key === 'watchlisted')?.evidence).toEqual({ severity: 'block_cod', reason: 'refused 4 parcels' });
  });

  it('counts recent orders by phone and by IP hash; old orders and the assessed order itself are left out', async () => {
    await orders(BURST_PHONE_ORDERS - 1, { status: 'cancelled' });
    await order({ status: 'cancelled', createdAt: new Date(Date.now() - OLDER_THAN_WINDOW_HOURS * MS_PER_HOUR) });
    expect((await risk.assess(input())).reasons.map((reason) => reason.key)).toEqual([]);

    const latest = await order({ status: 'cancelled' });
    const burst = await risk.assess(input());
    expect(burst.reasons).toMatchObject([{ key: 'burst_orders', evidence: { ordersByPhone: BURST_PHONE_ORDERS } }]);
    expect((await risk.assess(input({ excludeOrderId: latest.id }))).reasons).toEqual([]);

    await orders(BURST_IP_ORDERS, { phoneE164: OTHER_PHONE, status: 'cancelled' });
    const byIp = await risk.assess(input({ phoneE164: '+213555440033' }));
    expect(byIp.reasons).toMatchObject([{ key: 'burst_orders', evidence: { ordersByIp: BURST_IP_ORDERS + BURST_PHONE_ORDERS } }]);
    expect((await risk.assess(input({ phoneE164: '+213555440033', ipHash: null }))).reasons).toEqual([]);
  });

  it('finds an open earlier order as a possible duplicate and records the assessment on the order', async () => {
    const first = await order();
    const second = await order({ phoneE164: OTHER_PHONE });
    const result = await risk.assess(input());
    expect(result).toMatchObject({ duplicateOfOrderId: first.id, reasons: [{ key: 'duplicate_order', evidence: { orderNumber: first.orderNumber } }] });

    await ctx.prisma.$transaction((tx) => risk.record(second.id, result, tx));
    const stored = await ctx.prisma.riskAssessment.findFirstOrThrow({ where: { orderId: second.id } });
    expect(stored).toMatchObject({ score: result.score, level: result.level, rulesetVersion: result.rulesetVersion, duplicateOfOrderId: first.id });
    expect(stored.triggeredRules).toEqual(JSON.parse(JSON.stringify(result.reasons)));
    expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ riskScore: result.score, riskLevel: result.level });
  });

  it('a changed rule changes the ruleset version of later assessments', async () => {
    const before = (await risk.assess(input())).rulesetVersion;
    await ctx.prisma.riskRule.update({ where: { key: 'weak_address' }, data: { params: { minLength: LONGER_ADDRESS }, version: { increment: 1 } } });
    expect((await risk.assess(input())).rulesetVersion).not.toBe(before);
  });
});
