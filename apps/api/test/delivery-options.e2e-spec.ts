import { ConflictException, HttpStatus } from '@nestjs/common';
import type { DeliveryOptionsResponse } from '@nuvora/contracts';
import request from 'supertest';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import { ConnectionContextFactory } from '../src/modules/shipping/connections/connection-context.factory.js';
import { ProviderHttpClientFactory } from '../src/modules/shipping/core/provider-http-client.js';
import { DeliveryOptionsService } from '../src/modules/shipping/options/delivery-options.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 97;
const OTHER_WILAYA_ID = 98;
const COVERED_COMMUNE_ID = 9701;
const PARTLY_COVERED_COMMUNE_ID = 9702;
const OTHER_WILAYA_COMMUNE_ID = 9801;
const WILAYA = { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test options', nameAr: 'خيارات' };
const OTHER_WILAYA = { id: OTHER_WILAYA_ID, code: String(OTHER_WILAYA_ID), nameFr: 'Test options 2', nameAr: 'خيارات 2' };
const COMMUNES = [
  { id: COVERED_COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Covered', nameAr: 'مغطاة' },
  { id: PARTLY_COVERED_COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Partly covered', nameAr: 'مغطاة جزئيا' },
  { id: OTHER_WILAYA_COMMUNE_ID, wilayaId: OTHER_WILAYA_ID, nameFr: 'Elsewhere', nameAr: 'مكان آخر' },
];
const MS_PER_DAY = 86_400_000;
const STALE_DAYS = 8;
const DEFAULT_WEIGHT = 1000;
const HEAVY_GRAMS = 3000;
const LIGHT_BAND_GRAMS = 2000;
const FIRST_PRIORITY = 10;
const LATER_PRIORITY = 50;

type Option = DeliveryOptionsResponse['options'][number];

/** What checkout may offer for a commune: built from local data only, never invented, never a provider call. */
describe('Checkout delivery options (e2e)', () => {
  let ctx: TestContext;
  let options: DeliveryOptionsService;
  let yalidine: { connectionId: string; providerId: string };
  let zr: { connectionId: string; providerId: string };
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    options = ctx.app.get(DeliveryOptionsService);
  });

  const connect = async (code: string, isDefault: boolean) => {
    const provider = await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code } });
    const connection = await ctx.prisma.deliveryProviderAccount.create({ data: { providerId: provider.id, label: `${code} (manual)`, connectionMode: 'manual', status: 'connected', isDefault } });
    return { connectionId: connection.id, providerId: provider.id };
  };
  const cover = (target: { connectionId: string; providerId: string }, communeId: number | null, overrides: Record<string, unknown> = {}) =>
    ctx.prisma.providerLocationMapping.create({
      data: { providerId: target.providerId, accountId: target.connectionId, wilayaId: WILAYA_ID, communeId, externalCode: String(communeId ?? WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true, ...overrides },
    });
  const rate = (target: { connectionId: string; providerId: string }, deliveryMode: 'home' | 'stop_desk', customerFee: string, overrides: Record<string, unknown> = {}) =>
    ctx.prisma.shippingRate.create({ data: { providerId: target.providerId, accountId: target.connectionId, wilayaId: WILAYA_ID, deliveryMode, customerFee, carrierCost: '300.00', source: 'manual', ...overrides } });
  const desk = (target: { connectionId: string; providerId: string }, communeId: number, isActive = true) =>
    ctx.prisma.stopDesk.create({ data: { providerId: target.providerId, accountId: target.connectionId, externalId: `desk-${communeId}-${target.connectionId}`, wilayaId: WILAYA_ID, communeId, name: `Desk ${communeId}`, isActive } });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await Promise.all([WILAYA, OTHER_WILAYA].map((wilaya) => ctx.prisma.wilaya.upsert({ where: { id: wilaya.id }, update: {}, create: wilaya })));
    await Promise.all(COMMUNES.map((commune) => ctx.prisma.commune.upsert({ where: { id: commune.id }, update: {}, create: commune })));
    // Yalidine (default): the whole wilaya, home and stop desk. ZR: only the covered commune, home only.
    yalidine = await connect('yalidine', true);
    zr = await connect('zr_express', false);
    await cover(yalidine, null);
    await cover(zr, COVERED_COMMUNE_ID, { supportsStopDesk: false });
    await rate(yalidine, 'home', '600.00');
    await rate(yalidine, 'stop_desk', '400.00');
    await rate(zr, 'home', '550.00');
    await rate(zr, 'stop_desk', '350.00');
    await desk(yalidine, COVERED_COMMUNE_ID);
  });

  afterAll(async () => {
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.commune.deleteMany({ where: { id: { in: COMMUNES.map((commune) => commune.id) } } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: { in: [WILAYA_ID, OTHER_WILAYA_ID] } } });
    await ctx.app.close();
  });

  const optionsFor = (communeId = COVERED_COMMUNE_ID, extra: { weightGrams?: number; subtotal?: string } = {}) => options.deliveryOptions({ wilayaId: WILAYA_ID, communeId }, extra);
  const summary = (list: readonly Option[]) => list.map((option) => `${option.provider.code}:${option.deliveryMode}:${option.fee}`);

  it('without customer choice: one option per method, from the default connection when no rule applies', async () => {
    const result = await optionsFor();
    expect(result).toMatchObject({ available: true, customerSelectsProvider: false, weightGrams: DEFAULT_WEIGHT, weightSource: 'default' });
    expect(summary(result.options)).toEqual(['yalidine:home:600.00', 'yalidine:stop_desk:400.00']);
    expect(result.options[1]?.stopDesks.map((stopDesk) => stopDesk.communeId)).toEqual([COVERED_COMMUNE_ID]);
  });

  it('routing rules decide which connection serves a method, by priority', async () => {
    await ctx.prisma.shippingRule.create({ data: { providerId: zr.providerId, deliveryMode: 'home', priority: FIRST_PRIORITY } });
    await ctx.prisma.shippingRule.create({ data: { providerId: yalidine.providerId, priority: LATER_PRIORITY } });
    expect(summary((await optionsFor()).options)).toEqual(['zr_express:home:550.00', 'yalidine:stop_desk:400.00']);
  });

  it('with customer choice: every available provider and method', async () => {
    await ctx.app.get(SettingsService).update('shipping', { customerSelectsProvider: true }, { actorId: null });
    const result = await optionsFor();
    expect(result.customerSelectsProvider).toBe(true);
    // ZR has no stop desk coverage there: only its home option.
    expect(summary(result.options).toSorted()).toEqual(['yalidine:home:600.00', 'yalidine:stop_desk:400.00', 'zr_express:home:550.00']);
  });

  it('never assumes coverage: a commune without a deliverable mapping is not offered', async () => {
    await ctx.app.get(SettingsService).update('shipping', { customerSelectsProvider: true }, { actorId: null });
    await cover(yalidine, PARTLY_COVERED_COMMUNE_ID, { isDeliverable: false });
    expect((await optionsFor(PARTLY_COVERED_COMMUNE_ID)).options).toEqual([]);
    expect(summary((await optionsFor(COVERED_COMMUNE_ID)).options).some((entry) => entry.startsWith('zr_express'))).toBe(true);
  });

  it('a stale provider rate is not offered; a manual one is', async () => {
    await ctx.app.get(SettingsService).update('shipping', { customerSelectsProvider: true }, { actorId: null });
    await ctx.prisma.shippingRate.updateMany({ where: { accountId: zr.connectionId }, data: { source: 'api_sync', syncedAt: new Date(Date.now() - STALE_DAYS * MS_PER_DAY) } });
    expect(summary((await optionsFor()).options).some((entry) => entry.startsWith('zr_express'))).toBe(false);
  });

  it('respects disabled methods, unusable connections and the stop desk list', async () => {
    await ctx.app.get(SettingsService).update('shipping', { customerSelectsProvider: true }, { actorId: null });
    await ctx.prisma.deliveryProviderAccount.update({ where: { id: zr.connectionId }, data: { status: 'disabled' } });
    await ctx.prisma.stopDesk.updateMany({ data: { isActive: false } });
    expect(summary((await optionsFor()).options)).toEqual(['yalidine:home:600.00']);
    await ctx.prisma.deliveryProviderAccount.update({ where: { id: yalidine.connectionId }, data: { enabledModes: ['stop_desk'] } });
    expect((await optionsFor()).options).toEqual([]);
  });

  it('nothing deliverable: unavailable, no option', async () => {
    const result = await options.deliveryOptions({ wilayaId: OTHER_WILAYA_ID, communeId: OTHER_WILAYA_COMMUNE_ID }, {});
    expect(result).toMatchObject({ available: false, options: [] });
  });

  it('uses the parcel weight for the rate band, and free shipping from the rule threshold', async () => {
    await rate(yalidine, 'home', '450.00', { maxWeightGrams: LIGHT_BAND_GRAMS });
    expect(summary((await optionsFor(COVERED_COMMUNE_ID, { weightGrams: DEFAULT_WEIGHT })).options)[0]).toBe('yalidine:home:450.00');
    const heavy = await optionsFor(COVERED_COMMUNE_ID, { weightGrams: HEAVY_GRAMS });
    expect(heavy).toMatchObject({ weightGrams: HEAVY_GRAMS, weightSource: 'variants' });
    expect(summary(heavy.options)[0]).toBe('yalidine:home:600.00');

    await ctx.prisma.shippingRule.create({ data: { providerId: yalidine.providerId, freeShippingMin: '10000.00' } });
    const free = await optionsFor(COVERED_COMMUNE_ID, { subtotal: '12000.00' });
    expect(free.options[0]).toMatchObject({ fee: '0.00', freeShipping: true, freeShippingMin: '10000.00' });
    expect((await optionsFor(COVERED_COMMUNE_ID, { subtotal: '9000.00' })).options[0]).toMatchObject({ freeShipping: false });
  });

  it('a quote re-checks the choice and returns the snapshot to store on the order', async () => {
    const deskId = (await ctx.prisma.stopDesk.findFirstOrThrow()).id;
    const quote = await options.quote({ deliveryMode: 'stop_desk', stopDeskId: deskId }, { wilayaId: WILAYA_ID, communeId: COVERED_COMMUNE_ID }, {});
    expect(quote).toMatchObject({ connectionId: yalidine.connectionId, providerId: yalidine.providerId, providerCode: 'yalidine', deliveryMode: 'stop_desk', fee: '400.00', carrierCost: '300.00', rateSource: 'manual', stopDeskId: deskId, weightGrams: DEFAULT_WEIGHT, weightSource: 'default' });
    await expect(options.quote({ deliveryMode: 'stop_desk', stopDeskId: '0190f1c2-7a3b-7c4d-8e5f-0123456789ab' }, { wilayaId: WILAYA_ID, communeId: COVERED_COMMUNE_ID }, {})).rejects.toThrow(ConflictException);
    await expect(options.quote({ deliveryMode: 'home', connectionId: zr.connectionId }, { wilayaId: WILAYA_ID, communeId: PARTLY_COVERED_COMMUNE_ID }, {})).rejects.toThrow(ConflictException);
  });

  it('never calls a provider', async () => {
    const http = vi.spyOn(ctx.app.get(ProviderHttpClientFactory), 'forConnection');
    const calls = vi.spyOn(ctx.app.get(ConnectionContextFactory), 'forCall');
    await optionsFor();
    expect(http).not.toHaveBeenCalled();
    expect(calls).not.toHaveBeenCalled();
    http.mockRestore();
    calls.mockRestore();
  });

  it('is public at /api/checkout/delivery-options and refuses a commune of another wilaya', async () => {
    const response = await http().get(`/api/checkout/delivery-options?wilayaId=${WILAYA_ID}&communeId=${COVERED_COMMUNE_ID}`).expect(HttpStatus.OK);
    expect((response.body as DeliveryOptionsResponse).available).toBe(true);
    await http().get(`/api/checkout/delivery-options?wilayaId=${WILAYA_ID}&communeId=${OTHER_WILAYA_COMMUNE_ID}`).expect(HttpStatus.BAD_REQUEST);
    await http().get('/api/checkout/delivery-options?wilayaId=abc').expect(HttpStatus.BAD_REQUEST);
  });
});
