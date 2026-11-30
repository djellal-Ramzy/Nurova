import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import type { DashboardOverview, SystemRoleKey } from '@nuvora/contracts';
import request from 'supertest';
import { bearer, createUser, createTestApp, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const W1 = 80;
const W2 = 79;
const PERIOD = 'from=2026-10-01&to=2026-10-30';
const EMPTY_PERIOD = 'from=2025-01-01&to=2025-01-31';
const EMPTY_PERIOD_DAYS = 31;
const PERIOD_DAYS = 30;
const PHONE_SUFFIX_DIGITS = 5;
/** What the fixture below adds up to (orders placed in the period unless said otherwise). */
const FIXTURE = {
  placed: 10, awaiting: 2, confirmed: 5, cancelledAtCall: 3, shipped: 4, inTransit: 1, delivered: 2, refused: 1,
  decidedAtCall: 8, finishedShipments: 3, cashOrders: 3,
  w1Placed: 9, w1Finished: 3, lowerMinimum: 2, directOrders: 9, halfDelivered: 0.5,
  unitsPerProduct: 2, deliveredUnits: 4, unitsWithoutCost: 2, halfReturned: 0.5,
} as const;

type Line = { variantId: string; sku: string; quantity: number; lineTotal: string; unitCost: string | null; returnedQty?: number };
type ShipmentSpec = { status: string; carrierCost: string | null; deliveredAt?: string; returnedAt?: string };
type OrderSpec = {
  createdAt: string;
  status: string;
  total: string;
  wilayaId?: number;
  confirmedAt?: string;
  shippedAt?: string;
  deliveredAt?: string;
  lines?: Line[];
  shipments?: ShipmentSpec[];
  source?: { utm_source: string; utm_campaign: string };
};

/** Dashboard overview: cash vs cohort, rates, Algiers days, profit, wilayas, campaigns (task 2). */
describe('Analytics overview (e2e)', () => {
  let ctx: TestContext;
  let owner: string;
  let manager: string;
  let sequence = 0;
  const v1 = { id: '', sku: 'SKU-an-1' };
  const v2 = { id: '', sku: 'SKU-an-2' };
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { wilayaId: { in: [W1, W2] } } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: { in: [W1, W2] } } });
    await ctx.app.close();
  });

  const order = async (spec: OrderSpec): Promise<string> => {
    sequence += 1;
    const providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const customer = await ctx.prisma.customer.create({ data: { phoneE164: `+2135550${String(sequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`, fullName: `Client ${sequence}` } });
    const wilayaId = spec.wilayaId ?? W1;
    const created = await ctx.prisma.order.create({
      data: {
        orderNumber: `AN-${sequence}`,
        customerId: customer.id,
        shippingFullName: customer.fullName,
        shippingPhoneE164: customer.phoneE164,
        wilayaId,
        wilayaName: wilayaId === W1 ? 'Wilaya A' : 'Wilaya B',
        subtotal: spec.total,
        total: spec.total,
        codAmount: spec.total,
        status: spec.status,
        createdAt: new Date(spec.createdAt),
        confirmedAt: spec.confirmedAt ? new Date(spec.confirmedAt) : null,
        shippedAt: spec.shippedAt ? new Date(spec.shippedAt) : null,
        deliveredAt: spec.deliveredAt ? new Date(spec.deliveredAt) : null,
        items: {
          create: (spec.lines ?? []).map((line) => ({
            variantId: line.variantId,
            productTitle: 'Chemise',
            sku: line.sku,
            quantity: line.quantity,
            unitPrice: line.lineTotal,
            listPrice: line.lineTotal,
            lineTotal: line.lineTotal,
            unitCost: line.unitCost,
            returnedQty: line.returnedQty ?? 0,
          })),
        },
      },
      select: { id: true },
    });
    await (spec.shipments ?? []).reduce(async (previous, shipment, index) => {
      await previous;
      await ctx.prisma.shipment.create({
        data: {
          orderId: created.id,
          providerId,
          status: shipment.status,
          deliveryMode: 'home',
          idempotencyKey: `shipment:${created.id}:${index + 1}`,
          carrierCost: shipment.carrierCost,
          deliveredAt: shipment.deliveredAt ? new Date(shipment.deliveredAt) : null,
          returnedAt: shipment.returnedAt ? new Date(shipment.returnedAt) : null,
        },
      });
    }, Promise.resolve());
    if (spec.source) {
      await ctx.prisma.orderAttribution.create({ data: { orderId: created.id, firstTouch: spec.source, lastTouch: spec.source, source: spec.source.utm_source, campaign: spec.source.utm_campaign } });
    }
    return created.id;
  };

  const overview = async (query: string, as = owner): Promise<DashboardOverview> =>
    (await http().get(`/api/analytics/overview?${query}`).set('Authorization', as).expect(HttpStatus.OK)).body as DashboardOverview;

  beforeAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await Promise.all(
      [W1, W2].map((id) => ctx.prisma.wilaya.upsert({ where: { id }, update: {}, create: { id, code: String(id), nameFr: id === W1 ? 'Wilaya A' : 'Wilaya B', nameAr: 'ولاية' } })),
    );
    const product = await ctx.prisma.product.create({
      data: { status: 'active', translations: { create: { locale: 'fr', title: 'Chemise', slug: 'analytics-shirt' } }, variants: { create: [{ sku: v1.sku, title: 'M', price: '2500.00' }, { sku: v2.sku, title: 'L', price: '2200.00' }] } },
      include: { variants: true },
    });
    v1.id = product.variants.find((variant) => variant.sku === v1.sku)?.id ?? '';
    v2.id = product.variants.find((variant) => variant.sku === v2.sku)?.id ?? '';
    owner = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'owner', email: 'an-owner@nuvora.test' })));
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'an-manager@nuvora.test' })));

    // Placed in the period (10): 2 awaiting, 3 cancelled at the call, 5 confirmed.
    await order({ createdAt: '2026-10-02T09:00:00Z', status: 'awaiting_confirmation', total: '1000.00' });
    await order({ createdAt: '2026-10-03T09:00:00Z', status: 'awaiting_confirmation', total: '1000.00' });
    await order({ createdAt: '2026-10-04T09:00:00Z', status: 'cancelled', total: '1000.00' });
    await order({ createdAt: '2026-10-05T09:00:00Z', status: 'cancelled', total: '1000.00' });
    await order({ createdAt: '2026-10-06T09:00:00Z', status: 'cancelled', total: '1000.00' });
    // S1 delivered on 10 October (facebook / winter).
    await order({
      createdAt: '2026-10-07T09:00:00Z', status: 'delivered', total: '3000.00', confirmedAt: '2026-10-07T10:00:00Z', shippedAt: '2026-10-08T10:00:00Z', deliveredAt: '2026-10-10T10:00:00Z',
      lines: [{ variantId: v1.id, sku: v1.sku, quantity: 1, lineTotal: '2500.00', unitCost: '1000.00' }],
      shipments: [{ status: 'delivered', carrierCost: '400.00', deliveredAt: '2026-10-10T10:00:00Z' }],
      source: { utm_source: 'facebook', utm_campaign: 'winter' },
    });
    // S2 delivered at 23:30 UTC on 19 October = 20 October in Algiers; a first failed shipment attempt.
    await order({
      createdAt: '2026-10-08T09:00:00Z', status: 'delivered', total: '5000.00', confirmedAt: '2026-10-08T10:00:00Z', shippedAt: '2026-10-09T10:00:00Z', deliveredAt: '2026-10-19T23:30:00Z',
      lines: [{ variantId: v2.id, sku: v2.sku, quantity: FIXTURE.unitsPerProduct, lineTotal: '4400.00', unitCost: null, returnedQty: 1 }],
      shipments: [{ status: 'creation_failed', carrierCost: '400.00' }, { status: 'delivered', carrierCost: '450.00', deliveredAt: '2026-10-19T23:30:00Z' }],
    });
    // S3 refused at the door, its return received on 26 October.
    const refused = await order({
      createdAt: '2026-10-09T09:00:00Z', status: 'returned', total: '2000.00', confirmedAt: '2026-10-09T10:00:00Z', shippedAt: '2026-10-10T10:00:00Z',
      shipments: [{ status: 'returned_to_sender', carrierCost: '400.00', returnedAt: '2026-10-25T10:00:00Z' }],
    });
    await ctx.prisma.return.create({ data: { orderId: refused, kind: 'refusal', status: 'received', receivedAt: new Date('2026-10-26T10:00:00Z'), returnCost: '200.00' } });
    // S4 in transit, S5 confirmed and not shipped yet.
    await order({ createdAt: '2026-10-11T09:00:00Z', status: 'shipped', total: '1500.00', wilayaId: W2, confirmedAt: '2026-10-11T10:00:00Z', shippedAt: '2026-10-12T10:00:00Z' });
    await order({ createdAt: '2026-10-12T09:00:00Z', status: 'confirmed', total: '1500.00', confirmedAt: '2026-10-12T10:00:00Z' });

    // Placed in August, delivered in the period: cash only.
    await order({
      createdAt: '2026-08-15T09:00:00Z', status: 'delivered', total: '2000.00', confirmedAt: '2026-08-15T10:00:00Z', shippedAt: '2026-08-16T10:00:00Z', deliveredAt: '2026-10-05T10:00:00Z',
      lines: [{ variantId: v1.id, sku: v1.sku, quantity: 1, lineTotal: '1500.00', unitCost: '1000.00' }],
      shipments: [{ status: 'delivered', carrierCost: '350.00', deliveredAt: '2026-10-05T10:00:00Z' }],
    });
    // Previous period: one order placed and delivered in September.
    await order({
      createdAt: '2026-09-10T09:00:00Z', status: 'delivered', total: '4000.00', confirmedAt: '2026-09-10T10:00:00Z', shippedAt: '2026-09-11T10:00:00Z', deliveredAt: '2026-09-15T10:00:00Z',
      lines: [{ variantId: v1.id, sku: v1.sku, quantity: 1, lineTotal: '3500.00', unitCost: '1000.00' }],
    });
  });

  it('delivered money is the cash view: an order placed in August and delivered in the period counts', async () => {
    const result = await overview(PERIOD);
    expect(result.period).toEqual({ from: '2026-10-01', to: '2026-10-30', days: PERIOD_DAYS });
    expect(result.cash).toEqual({
      deliveredMoney: { current: '10000.00', previous: '4000.00' },
      deliveredOrders: { current: FIXTURE.cashOrders, previous: 1 },
      averageDeliveredOrder: { current: '3333.33', previous: '4000.00' },
    });
  });

  it('pipeline follows orders placed in the period; rates leave undecided orders out', async () => {
    const result = await overview(PERIOD);
    expect(result.pipeline.current).toEqual({
      placed: FIXTURE.placed, awaitingConfirmation: FIXTURE.awaiting, confirmed: FIXTURE.confirmed, cancelledAtConfirmation: FIXTURE.cancelledAtCall,
      shipped: FIXTURE.shipped, inTransit: FIXTURE.inTransit, delivered: FIXTURE.delivered, refusedOrReturned: FIXTURE.refused,
    });
    expect(result.pipeline.previous).toMatchObject({ placed: 1, confirmed: 1, shipped: 1, delivered: 1 });
    expect(result.rates.confirmation.current).toBeCloseTo(FIXTURE.confirmed / FIXTURE.decidedAtCall);
    expect(result.rates.delivery.current).toBeCloseTo(FIXTURE.delivered / FIXTURE.finishedShipments);
    expect(result.rates.delivery.previous).toBe(1);
  });

  it('Algiers day boundary: 23:30 UTC on 19 October is delivered money of 20 October', async () => {
    const { daily } = await overview(PERIOD);
    expect(daily).toHaveLength(PERIOD_DAYS);
    expect(daily.find((day) => day.date === '2026-10-19')).toEqual({ date: '2026-10-19', deliveredMoney: '0.00', deliveredOrders: 0 });
    expect(daily.find((day) => day.date === '2026-10-20')).toEqual({ date: '2026-10-20', deliveredMoney: '5000.00', deliveredOrders: 1 });
  });

  it('estimated profit for reports.financial: costs of goods, ended shipments and received returns; one cost per shipment', async () => {
    const result = await overview(PERIOD);
    // 10000 − goods (1000 + 1000) − carriers ended in the period (400 + 450 + 400 + 350) − return received (200).
    expect(result.profit).toEqual({ estimated: { current: '6200.00', previous: '3000.00' }, deliveredUnits: FIXTURE.deliveredUnits, unitsWithoutCost: FIXTURE.unitsWithoutCost });
    expect((await overview(PERIOD, manager)).profit).toBeNull();
  });

  it('top products by delivered units, with delivered money and return rate', async () => {
    const { topProducts } = await overview(PERIOD);
    expect(topProducts).toEqual([
      { variantId: v2.id, title: 'Chemise', sku: v2.sku, deliveredUnits: FIXTURE.unitsPerProduct, deliveredMoney: '4400.00', returnRate: FIXTURE.halfReturned },
      { variantId: v1.id, title: 'Chemise', sku: v1.sku, deliveredUnits: FIXTURE.unitsPerProduct, deliveredMoney: '4000.00', returnRate: 0 },
    ]);
  });

  it('wilaya delivery rate hidden below the minimum of finished shipments; shown once the setting allows it', async () => {
    const hidden = await overview(PERIOD);
    expect(hidden.wilayas.find((wilaya) => wilaya.wilayaId === W1)).toEqual({ wilayaId: W1, name: 'Wilaya A', placed: FIXTURE.w1Placed, finishedShipments: FIXTURE.w1Finished, deliveryRate: null, belowAverage: false });
    await ctx.prisma.storeSetting.create({ data: { namespace: 'reports', key: 'minShipmentsForRate', value: FIXTURE.lowerMinimum } });
    const shown = await overview(PERIOD);
    const w1 = shown.wilayas.find((wilaya) => wilaya.wilayaId === W1);
    expect(w1?.deliveryRate).toBeCloseTo(FIXTURE.delivered / FIXTURE.finishedShipments);
    expect(w1?.belowAverage).toBe(false);
    expect(shown.wilayas.find((wilaya) => wilaya.wilayaId === W2)).toMatchObject({ placed: 1, finishedShipments: 0, deliveryRate: null });
    await ctx.prisma.storeSetting.deleteMany({ where: { namespace: 'reports' } });
  });

  it('campaigns by delivered money; orders without campaign data are "direct"', async () => {
    const { campaigns } = await overview(PERIOD);
    expect(campaigns).toEqual([
      { source: 'direct', campaign: null, orders: FIXTURE.directOrders, deliveryRate: FIXTURE.halfDelivered, deliveredMoney: '5000.00' },
      { source: 'facebook', campaign: 'winter', orders: 1, deliveryRate: 1, deliveredMoney: '3000.00' },
    ]);
  });

  it('empty period: zeros, null rates and averages, empty lists, one zero entry per day', async () => {
    const result = await overview(EMPTY_PERIOD);
    expect(result.cash.deliveredMoney.current).toBe('0.00');
    expect(result.cash.averageDeliveredOrder.current).toBeNull();
    expect(result.rates).toEqual({ confirmation: { current: null, previous: null }, delivery: { current: null, previous: null } });
    expect(result.pipeline.current.placed).toBe(0);
    expect(result.daily).toHaveLength(EMPTY_PERIOD_DAYS);
    expect(result.daily.every((day) => day.deliveredOrders === 0 && day.deliveredMoney === '0.00')).toBe(true);
    expect([result.topProducts, result.wilayas, result.campaigns]).toEqual([[], [], []]);
    expect(result.profit?.estimated.current).toBe('0.00');
  });

  it('permissions and period validation', async () => {
    const marketing = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'an-marketing@nuvora.test' })));
    expect((await overview(PERIOD, marketing)).profit).toBeNull();
    await ctx.prisma.role.create({ data: { key: 'no_reports', name: 'No reports', isSystem: false } });
    const outsider = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'no_reports' as SystemRoleKey, email: `an-outsider-${randomUUID()}@nuvora.test` })));
    await http().get(`/api/analytics/overview?${PERIOD}`).set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
    await http().get(`/api/analytics/overview?${PERIOD}`).expect(HttpStatus.UNAUTHORIZED);
    const invalid = await http().get('/api/analytics/overview?from=2026-10-30&to=2026-10-01').set('Authorization', owner).expect(HttpStatus.BAD_REQUEST);
    expect(invalid.body.code).toBe('invalid_period');
  });
});
