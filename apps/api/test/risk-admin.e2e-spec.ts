import { HttpStatus } from '@nestjs/common';
import { WATCHLIST_MAX_DAYS, type RiskRuleView, type WatchlistEntryView } from '@nuvora/contracts';
import request from 'supertest';
import { RiskService, type RiskInput } from '../src/modules/risk/risk.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const MS_PER_DAY = 86_400_000;
const THIRTY = 30;
const TOLERANCE_MS = 60_000;
const NEW_WEIGHT = 45;
const TWO = 2;
const THREE = 3;
const MIN_ADDRESS = 20;
const TOO_HEAVY = 500;
const PHONE = '0555 31 41 59';
const PHONE_E164 = '+213555314159';
const ORDER_INPUT: RiskInput = { phoneE164: PHONE_E164, fullName: 'Amina Benali', addressLine: 'Cité 200 logements, bloc B', deliveryMode: 'home', total: '3100.00', ipHash: null };

/** Risk administration: rules, watchlist, overrides (task D4). */
describe('Risk administration (e2e)', () => {
  let ctx: TestContext;
  let admin: string;
  let viewer: string;
  const http = () => request(ctx.app.getHttpServer());
  const assess = (input: Partial<RiskInput> = {}) => ctx.app.get(RiskService).assess({ ...ORDER_INPUT, ...input });

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.watchlistEntry.deleteMany();
    // Rules are store data (not reset with users): back to the defaults for every test.
    await ctx.prisma.riskRule.deleteMany();
    await ctx.app.get(RiskService).seedDefaults();
    admin = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'administrator', email: 'risk-admin@nuvora.test' })));
    viewer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'risk-viewer@nuvora.test' })));
  });

  afterAll(async () => {
    await ctx.prisma.watchlistEntry.deleteMany();
    await ctx.prisma.riskRule.deleteMany();
    await ctx.app.get(RiskService).seedDefaults();
    await resetDatabase(ctx.prisma);
    await ctx.app.close();
  });

  const addEntry = (body: object, as = admin) => http().post('/api/risk/watchlist').set('Authorization', as).send(body);

  describe('watchlist', () => {
    it('watchlist reason + expiry ≤180 d', async () => {
      await addEntry({ phone: PHONE, reason: '', severity: 'watch', days: THIRTY }).expect(HttpStatus.BAD_REQUEST);
      await addEntry({ phone: PHONE, reason: 'Refused twice', severity: 'watch', days: WATCHLIST_MAX_DAYS + 1 }).expect(HttpStatus.BAD_REQUEST);
      await addEntry({ phone: PHONE, reason: 'Refused twice', severity: 'watch', days: 0 }).expect(HttpStatus.BAD_REQUEST);
      await addEntry({ phone: 'not a phone', reason: 'Refused twice', severity: 'watch', days: THIRTY }).expect(HttpStatus.BAD_REQUEST);
      await addEntry({ phone: PHONE, reason: 'Refused twice', severity: 'watch', days: THIRTY }, viewer).expect(HttpStatus.FORBIDDEN);
      expect(await ctx.prisma.watchlistEntry.count()).toBe(0);

      const entry = (await addEntry({ phone: PHONE, reason: 'Refused twice', severity: 'block_cod', days: THIRTY }).expect(HttpStatus.CREATED)).body as WatchlistEntryView;
      expect(entry).toMatchObject({ phone: PHONE_E164, reason: 'Refused twice', severity: 'block_cod', active: true, addedByName: 'Test administrator' });
      expect(Math.abs(new Date(entry.expiresAt).getTime() - (Date.now() + THIRTY * MS_PER_DAY))).toBeLessThan(TOLERANCE_MS);
      const longest = (await addEntry({ phone: PHONE, reason: 'Longest allowed', severity: 'watch', days: WATCHLIST_MAX_DAYS }).expect(HttpStatus.CREATED)).body as WatchlistEntryView;
      expect(longest.active).toBe(true);

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'watchlist.added', entityId: entry.id } });
      expect(audit.after).toMatchObject({ severity: 'block_cod', days: THIRTY });

      // Readers see it; the phone filter takes any format.
      const listed = (await http().get('/api/risk/watchlist').query({ phone: '+213 555 31 41 59', active: 'true' }).set('Authorization', viewer).expect(HttpStatus.OK)).body as WatchlistEntryView[];
      expect(listed.map((row) => row.id).toSorted()).toEqual([entry.id, longest.id].toSorted());
    });

    it('a block_cod entry holds the next order', async () => {
      await addEntry({ phone: PHONE, reason: 'Refused twice', severity: 'block_cod', days: THIRTY }).expect(HttpStatus.CREATED);
      const result = await assess();
      expect(result.hold).toBe('block_cod');
      expect(result.reasons.map((reason) => reason.key)).toContain('watchlisted');
    });

    it('lift needs reason; lifted entries stop counting; lifting twice → 409', async () => {
      const entry = (await addEntry({ phone: PHONE, reason: 'Refused twice', severity: 'block_cod', days: THIRTY }).expect(HttpStatus.CREATED)).body as WatchlistEntryView;
      const lift = (body: object, as = admin) => http().post(`/api/risk/watchlist/${entry.id}/lift`).set('Authorization', as).send(body);

      await lift({ reason: '' }).expect(HttpStatus.BAD_REQUEST);
      await lift({}).expect(HttpStatus.BAD_REQUEST);
      await lift({ reason: 'Paid in person' }, viewer).expect(HttpStatus.FORBIDDEN);
      expect((await ctx.prisma.watchlistEntry.findUniqueOrThrow({ where: { id: entry.id } })).liftedAt).toBeNull();

      const lifted = (await lift({ reason: 'Paid in person' }).expect(HttpStatus.OK)).body as WatchlistEntryView;
      expect(lifted).toMatchObject({ active: false, liftReason: 'Paid in person' });
      expect((await assess()).hold).toBeNull();
      expect((await lift({ reason: 'Again' }).expect(HttpStatus.CONFLICT)).body.code).toBe('already_lifted');
      expect(await ctx.prisma.auditLog.count({ where: { action: 'watchlist.lifted', entityId: entry.id } })).toBe(1);
    });
  });

  describe('overrides', () => {
    const setOverride = (body: object, as = admin) => http().put('/api/risk/overrides').set('Authorization', as).send(body);

    it('override affects next assessment (blocked → hold, trusted → score 0, removed → normal)', async () => {
      const customer = await ctx.prisma.customer.create({ data: { phoneE164: PHONE_E164, fullName: 'Amina Benali' } });
      const before = await assess();
      expect(before.hold).toBeNull();

      await setOverride({ phone: PHONE, override: 'blocked', reason: 'Fake orders' }).expect(HttpStatus.OK);
      const blocked = await assess();
      expect(blocked.hold).toBe('block_cod');
      expect(blocked.reasons.map((reason) => reason.key)).toContain('manual_override');

      await setOverride({ phone: PHONE, override: 'trusted', reason: 'Known customer' }).expect(HttpStatus.OK);
      const trusted = await assess({ addressLine: 'B' });
      expect(trusted.score).toBe(0);
      expect(trusted.hold).toBeNull();

      const listed = (await http().get('/api/risk/overrides').set('Authorization', viewer).expect(HttpStatus.OK)).body;
      expect(listed).toEqual([expect.objectContaining({ customerId: customer.id, override: 'trusted', reason: 'Known customer' })]);

      expect((await setOverride({ phone: PHONE, override: null, reason: 'Back to normal' }).expect(HttpStatus.OK)).body).toEqual({});
      expect((await assess()).reasons.map((reason) => reason.key)).not.toContain('manual_override');
      expect(await ctx.prisma.auditLog.count({ where: { action: 'risk.override_set', entityId: customer.id } })).toBe(THREE);
    });

    it('needs a reason, a known customer and customers.manage_risk', async () => {
      await setOverride({ phone: PHONE, override: 'blocked', reason: 'Fake orders' }).expect(HttpStatus.NOT_FOUND);
      await ctx.prisma.customer.create({ data: { phoneE164: PHONE_E164, fullName: 'Amina Benali' } });
      await setOverride({ phone: PHONE, override: 'blocked', reason: ' ' }).expect(HttpStatus.BAD_REQUEST);
      await setOverride({ phone: PHONE, override: 'vip', reason: 'Fake orders' }).expect(HttpStatus.BAD_REQUEST);
      await setOverride({ phone: PHONE, override: 'blocked', reason: 'Fake orders' }, viewer).expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('rules', () => {
    const update = (key: string, body: object, as = admin) => http().patch(`/api/risk/rules/${key}`).set('Authorization', as).send(body);

    it('lists every rule with its defaults', async () => {
      const rules = (await http().get('/api/risk/rules').set('Authorization', viewer).expect(HttpStatus.OK)).body as RiskRuleView[];
      const weak = rules.find((rule) => rule.key === 'weak_address');
      expect(weak).toMatchObject({ isActive: true, version: 1 });
      expect(weak?.params).toEqual(weak?.defaultParams);
    });

    it('a change bumps the version, applies to the next assessment, and is audited', async () => {
      const shortAddress = { addressLine: 'B' };
      const weightBefore = (await assess(shortAddress)).reasons.find((reason) => reason.key === 'weak_address')?.weight;

      const changed = (await update('weak_address', { weight: NEW_WEIGHT, params: { minLength: MIN_ADDRESS } }).expect(HttpStatus.OK)).body as RiskRuleView;
      expect(changed).toMatchObject({ weight: NEW_WEIGHT, version: TWO, params: { minLength: MIN_ADDRESS } });
      const after = await assess({ addressLine: 'Rue des Frères 12' });
      expect(after.reasons.find((reason) => reason.key === 'weak_address')).toMatchObject({ weight: NEW_WEIGHT, version: TWO });
      expect(weightBefore).not.toBe(NEW_WEIGHT);

      await update('weak_address', { isActive: false }).expect(HttpStatus.OK);
      expect((await assess(shortAddress)).reasons.map((reason) => reason.key)).not.toContain('weak_address');

      const audits = await ctx.prisma.auditLog.findMany({ where: { action: 'risk.rule_updated', entityId: 'weak_address' }, orderBy: { createdAt: 'asc' } });
      expect(audits).toHaveLength(TWO);
      expect(audits[0].after).toMatchObject({ weight: NEW_WEIGHT, version: TWO });
    });

    it('limits: weight range, the rule’s own settings only, permission', async () => {
      await update('weak_address', { weight: TOO_HEAVY }).expect(HttpStatus.BAD_REQUEST);
      await update('weak_address', { params: { somethingElse: THREE } }).expect(HttpStatus.BAD_REQUEST);
      await update('weak_address', { params: { minLength: -1 } }).expect(HttpStatus.BAD_REQUEST);
      await update('no_such_rule', { weight: 1 }).expect(HttpStatus.NOT_FOUND);
      await update('weak_address', { weight: 1 }, viewer).expect(HttpStatus.FORBIDDEN);
      expect((await ctx.prisma.riskRule.findUniqueOrThrow({ where: { key: 'weak_address' } })).version).toBe(1);
    });
  });
});
