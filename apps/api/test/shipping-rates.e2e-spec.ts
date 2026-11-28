import { HttpStatus } from '@nestjs/common';
import type { NormalizedShipmentStatus } from '@nuvora/contracts';
import request from 'supertest';
import { IntegrationCredentialService } from '../src/modules/integrations/integration-credential.service.js';
import { OutboxWorker } from '../src/modules/outbox/outbox-worker.service.js';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import { BaseProviderAdapter, MINIMAL_CAPABILITIES, NO_OPERATIONS } from '../src/modules/shipping/core/base-provider-adapter.js';
import type { AdapterDefinition, ProviderCapabilities, ProviderRate, ProviderResult } from '../src/modules/shipping/core/provider-adapter.js';
import { ProviderRegistry } from '../src/modules/shipping/core/provider-registry.js';
import { ShippingRatesService } from '../src/modules/shipping/rates/shipping-rates.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up wilaya codes (not 1-58) used only here. */
const WILAYA_A_ID = 93;
const WILAYA_B_ID = 94;
const UNKNOWN_WILAYA_ID = 999;
const MONEY_DECIMALS = 2;
const THREE_CHANGES = 3;
const DEFAULT_FRESHNESS_HOURS = 168;
const GENERIC_PRIORITY = 200;
const SPECIFIC_PRIORITY = 10;
const HEAVY_MIN_GRAMS = 5000;
const WILAYA_A = { id: WILAYA_A_ID, code: String(WILAYA_A_ID), nameFr: 'Test rates A', nameAr: 'اختبار أ' };
const WILAYA_B = { id: WILAYA_B_ID, code: String(WILAYA_B_ID), nameFr: 'Test rates B', nameAr: 'اختبار ب' };
const PROVIDER_CODE = 'test_mock_rates';
const MS_PER_DAY = 86_400_000;
const STALE_DAYS = 8;
const LONGER_FRESHNESS_HOURS = 240;
const PARCEL_GRAMS = 1000;
const HEAVY_GRAMS = 4000;
const LIGHT_BAND_GRAMS = 2000;
const SYNCED_RATES = 2;

/** Rates whose answer each test sets. */
class RatesProvider extends BaseProviderAdapter {
  readonly definition: AdapterDefinition = { family: 'mock-rates', integrationMode: 'direct', credentialFields: [{ key: 'token', label: 'Token', secret: true, required: true }], adapterVersion: 'test', docs: null };
  next: ProviderResult<readonly ProviderRate[]> = { ok: true, value: [] };

  getCapabilities(): ProviderCapabilities {
    return { ...MINIMAL_CAPABILITIES, operations: { ...NO_OPERATIONS, getRates: true }, rates: { source: 'api', byWeight: true } };
  }

  override async getRates(): Promise<ProviderResult<readonly ProviderRate[]>> {
    return this.next;
  }

  mapStatus(): NormalizedShipmentStatus | null {
    return null;
  }
}

const BY_CODE: ProviderRate = { externalWilayaCode: 'X93', officialWilayaCode: WILAYA_A.id, deliveryMode: 'home', maxWeightGrams: null, carrierCost: '450.00', returnCost: '200.00' };
const BY_MAPPING: ProviderRate = { externalWilayaCode: 'X94', officialWilayaCode: null, deliveryMode: 'stop_desk', maxWeightGrams: null, carrierCost: '300.00', returnCost: null };
const UNKNOWN: ProviderRate = { externalWilayaCode: 'X00', officialWilayaCode: null, deliveryMode: 'home', maxWeightGrams: null, carrierCost: '999.00', returnCost: null };

type Rate = { id: string; wilaya: { id: number }; deliveryMode: string; customerFee: string; carrierCost: string; source: string; isActive: boolean; fresh: boolean };

/** Rates entered by hand or synchronised from the provider; synchronised ones expire, manual ones never do. */
describe('Shipping rates and rules (e2e)', () => {
  let ctx: TestContext;
  let provider: RatesProvider;
  let manager: string;
  let connectionId: string;
  let manualConnectionId: string;
  let providerId: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    provider = new RatesProvider();
    ctx.app.get(ProviderRegistry).register(provider);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await Promise.all([WILAYA_A, WILAYA_B].map((wilaya) => ctx.prisma.wilaya.upsert({ where: { id: wilaya.id }, update: {}, create: wilaya })));
    providerId = (await ctx.prisma.deliveryProvider.upsert({ where: { code: PROVIDER_CODE }, update: { isSupported: true }, create: { code: PROVIDER_CODE, name: 'Rates carrier', apiFamily: 'mock-rates' } })).id;
    const credential = await ctx.app.get(IntegrationCredentialService).save({ provider: PROVIDER_CODE, label: 'API', secrets: { token: 't' } });
    connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'API', connectionMode: 'api', credentialId: credential.id, status: 'connected' } })).id;
    manualConnectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Manual', connectionMode: 'manual', status: 'connected' } })).id;
    // A confirmed wilaya-level mapping: how a rate without an official code finds its wilaya.
    await ctx.prisma.providerLocationMapping.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_B.id, externalCode: 'X94', status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true } });
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'orders@nuvora.test' })));
    provider.next = { ok: true, value: [BY_CODE, BY_MAPPING, UNKNOWN] };
  });

  afterAll(async () => {
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.deliveryProvider.deleteMany({ where: { code: PROVIDER_CODE } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: { in: [WILAYA_A.id, WILAYA_B.id] } } });
    await ctx.app.close();
  });

  const rates = async (id = connectionId) => (await http().get(`/api/shipping/connections/${id}/rates`).set('Authorization', manager).expect(HttpStatus.OK)).body as Rate[];
  const addRate = (id: string, body: Record<string, unknown>) => http().post(`/api/shipping/connections/${id}/rates`).set('Authorization', manager).send(body);
  const syncRates = async () => {
    await http().post(`/api/shipping/connections/${connectionId}/sync-rates`).set('Authorization', manager).expect(HttpStatus.ACCEPTED);
    await ctx.app.get(OutboxWorker).runDue(new Date());
  };
  const usable = (id: string, wilayaId: number, deliveryMode: 'home' | 'stop_desk', weightGrams = PARCEL_GRAMS) =>
    ctx.app.get(ShippingRatesService).usableRate({ connectionId: id, wilayaId, deliveryMode, weightGrams, now: new Date() });

  it('staff enter, change and switch off rates by hand', async () => {
    const created = await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00' }).expect(HttpStatus.CREATED);
    expect(created.body).toMatchObject({ source: 'manual', customerFee: '600.00', isActive: true, fresh: true });
    await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'home', customerFee: '700.00', carrierCost: '450.00' }).expect(HttpStatus.CONFLICT);

    const id = (created.body as Rate).id;
    await http().patch(`/api/shipping/rates/${id}`).set('Authorization', manager).send({ customerFee: '650.00' }).expect(HttpStatus.OK);
    expect((await usable(manualConnectionId, WILAYA_A.id, 'home'))?.customerFee.toFixed(MONEY_DECIMALS)).toBe('650.00');
    await http().patch(`/api/shipping/rates/${id}`).set('Authorization', manager).send({ isActive: false }).expect(HttpStatus.OK);
    expect(await usable(manualConnectionId, WILAYA_A.id, 'home')).toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipping.rate_changed' } })).toBe(THREE_CHANGES);
  });

  it('refuses invalid rates', async () => {
    await addRate(manualConnectionId, { wilayaId: UNKNOWN_WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00' }).expect(HttpStatus.BAD_REQUEST);
    await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'home', customerFee: '-1.00', carrierCost: '450.00' }).expect(HttpStatus.BAD_REQUEST);
    await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'drone', customerFee: '600.00', carrierCost: '450.00' }).expect(HttpStatus.BAD_REQUEST);
    await ctx.prisma.deliveryProviderAccount.update({ where: { id: manualConnectionId }, data: { enabledModes: ['home'] } });
    await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'stop_desk', customerFee: '600.00', carrierCost: '450.00' }).expect(HttpStatus.BAD_REQUEST);
  });

  it('picks the narrowest weight band that fits, falling back to the default band', async () => {
    await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'home', maxWeightGrams: LIGHT_BAND_GRAMS, customerFee: '500.00', carrierCost: '400.00' }).expect(HttpStatus.CREATED);
    await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'home', customerFee: '900.00', carrierCost: '700.00' }).expect(HttpStatus.CREATED);
    expect((await usable(manualConnectionId, WILAYA_A.id, 'home', PARCEL_GRAMS))?.customerFee.toFixed(MONEY_DECIMALS)).toBe('500.00');
    expect((await usable(manualConnectionId, WILAYA_A.id, 'home', HEAVY_GRAMS))?.customerFee.toFixed(MONEY_DECIMALS)).toBe('900.00');
  });

  it('synchronises provider rates: by official code or confirmed mapping, never for unknown places', async () => {
    await syncRates();
    const synced = await rates();
    expect(synced).toHaveLength(SYNCED_RATES);
    expect(synced.find((rate) => rate.wilaya.id === WILAYA_A.id)).toMatchObject({ source: 'api_sync', carrierCost: '450.00', customerFee: '450.00', fresh: true });
    expect(synced.find((rate) => rate.wilaya.id === WILAYA_B.id)).toMatchObject({ deliveryMode: 'stop_desk' });
    const run = await ctx.prisma.shippingSyncRun.findFirstOrThrow({ where: { accountId: connectionId, kind: 'rates' } });
    expect(run).toMatchObject({ status: 'succeeded', counts: expect.objectContaining({ saved: SYNCED_RATES, unresolved: 1 }) });
  });

  it('synchronised rates are read-only; rates typed by hand are never overwritten by a sync', async () => {
    const manual = await addRate(connectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'home', customerFee: '800.00', carrierCost: '450.00' }).expect(HttpStatus.CREATED);
    await syncRates();
    expect((await usable(connectionId, WILAYA_A.id, 'home'))?.customerFee.toFixed(MONEY_DECIMALS)).toBe('800.00');
    const synced = (await rates()).find((rate) => rate.source === 'api_sync');
    await http().patch(`/api/shipping/rates/${synced?.id}`).set('Authorization', manager).send({ customerFee: '1.00' }).expect(HttpStatus.CONFLICT);
    expect((manual.body as Rate).source).toBe('manual');
  });

  it('a stale synchronised rate is hidden until the next successful sync; manual rates never go stale', async () => {
    await syncRates();
    await addRate(manualConnectionId, { wilayaId: WILAYA_A.id, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00' }).expect(HttpStatus.CREATED);
    const longAgo = new Date(Date.now() - STALE_DAYS * MS_PER_DAY);
    await ctx.prisma.shippingRate.updateMany({ where: { source: 'api_sync' }, data: { syncedAt: longAgo } });
    await ctx.prisma.shippingRate.updateMany({ where: { source: 'manual' }, data: { updatedAt: longAgo } });

    expect(await usable(connectionId, WILAYA_A.id, 'home')).toBeNull();
    expect((await rates()).find((rate) => rate.wilaya.id === WILAYA_A.id)?.fresh).toBe(false);
    expect(await usable(manualConnectionId, WILAYA_A.id, 'home')).not.toBeNull();

    // The freshness setting applies when rates are read, not when they were synced.
    await ctx.app.get(SettingsService).update('shipping', { rateMaxAgeHours: LONGER_FRESHNESS_HOURS }, { actorId: null });
    expect(await usable(connectionId, WILAYA_A.id, 'home')).not.toBeNull();
    await ctx.app.get(SettingsService).update('shipping', { rateMaxAgeHours: DEFAULT_FRESHNESS_HOURS }, { actorId: null });

    await syncRates();
    expect(await usable(connectionId, WILAYA_A.id, 'home')).not.toBeNull();
  });

  it('a failed or empty rate sync keeps the previous rates', async () => {
    await syncRates();
    provider.next = { ok: false, error: { kind: 'temporary', message: 'Provider unavailable' } };
    await syncRates();
    provider.next = { ok: true, value: [] };
    await syncRates();
    expect(await rates()).toHaveLength(SYNCED_RATES);
    const failed = await ctx.prisma.shippingSyncRun.findMany({ where: { accountId: connectionId, kind: 'rates', status: 'failed' } });
    expect(failed.map((run) => run.error)).toEqual(['Provider unavailable', expect.stringContaining('no rates')]);
  });

  it('rates missing from a complete sync are switched off', async () => {
    await syncRates();
    provider.next = { ok: true, value: [BY_CODE] };
    await syncRates();
    expect((await rates()).find((rate) => rate.wilaya.id === WILAYA_B.id)).toMatchObject({ isActive: false });
  });

  it('a provider without a rate list cannot be synchronised; its rates are entered by hand', async () => {
    await http().post(`/api/shipping/connections/${manualConnectionId}/sync-rates`).set('Authorization', manager).expect(HttpStatus.CONFLICT);
  });

  it('routing rules: create, list by priority, change, switch off', async () => {
    const generic = await http().post('/api/shipping/rules').set('Authorization', manager).send({ providerId, priority: GENERIC_PRIORITY }).expect(HttpStatus.CREATED);
    const specific = await http()
      .post('/api/shipping/rules')
      .set('Authorization', manager)
      .send({ providerId, wilayaId: WILAYA_A.id, deliveryMode: 'home', priority: SPECIFIC_PRIORITY, freeShippingMin: '10000.00' })
      .expect(HttpStatus.CREATED);
    const listed = (await http().get('/api/shipping/rules').set('Authorization', manager).expect(HttpStatus.OK)).body as { id: string }[];
    expect(listed.map((rule) => rule.id)).toEqual([(specific.body as { id: string }).id, (generic.body as { id: string }).id]);
    await http().patch(`/api/shipping/rules/${(generic.body as { id: string }).id}`).set('Authorization', manager).send({ isActive: false }).expect(HttpStatus.OK);
    await http().post('/api/shipping/rules').set('Authorization', manager).send({ providerId, minWeightGrams: HEAVY_MIN_GRAMS, maxWeightGrams: PARCEL_GRAMS }).expect(HttpStatus.BAD_REQUEST);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipping.rule_changed' } })).toBe(THREE_CHANGES);
  });

  it('reading needs shipping.read and changing needs shipping.manage', async () => {
    const inventory = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
    await http().get(`/api/shipping/connections/${connectionId}/rates`).set('Authorization', inventory).expect(HttpStatus.OK);
    await http().post(`/api/shipping/connections/${manualConnectionId}/rates`).set('Authorization', inventory).send({}).expect(HttpStatus.FORBIDDEN);
    await http().post('/api/shipping/rules').set('Authorization', inventory).send({ providerId }).expect(HttpStatus.FORBIDDEN);
  });
});
