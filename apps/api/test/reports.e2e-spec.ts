import { HttpStatus } from '@nestjs/common';
import type { AttentionCounts, CarriersReportRow, ConfirmationReportRow, ProductsReportRow, Report, SalesReportRow, WilayasReportRow } from '@nuvora/contracts';
import request from 'supertest';
import { createAnalyticsFixture, FIXTURE_W1, FIXTURE_W2 } from './support/analytics-fixture.js';
import { bearer, createUser, createTestApp, login, resetDatabase, type TestContext } from './support/harness.js';

const PERIOD = 'from=2026-10-01&to=2026-10-30';
const PERIOD_DAYS = 30;
/** What the fixture adds up to. */
const TWO = 2;
const THREE = 3;
const AGENT_A_CALLS = 4;
const AGENT_A_AVERAGE_ATTEMPTS = 1.5;
const AVERAGE_DAYS = 2.5;
const W2_PLACED = 5;
const LOW_STOCK_ON_HAND = 2;
const LOW_STOCK_THRESHOLD = 5;
const PLENTY_ON_HAND = 50;
const EXPECTED = {
  agentACalls: AGENT_A_CALLS, agentAConfirmed: TWO, agentARate: TWO / THREE, agentAAverageAttempts: AGENT_A_AVERAGE_ATTEMPTS,
  w1Placed: TWO, w1Money: '5000.00', w1AverageDays: AVERAGE_DAYS, w2Placed: W2_PLACED, w2ConfirmationRate: TWO / THREE,
  carrierShipped: THREE, carrierDelivered: TWO, carrierRate: TWO / THREE, carrierAverageDays: AVERAGE_DAYS,
  v1PlacedUnits: TWO, lowStockOnHand: LOW_STOCK_ON_HAND, lowStockThreshold: LOW_STOCK_THRESHOLD, plentyOnHand: PLENTY_ON_HAND,
} as const;

/** Attention counts and the five reports, CSV included (task 3). */
describe('Reports (e2e)', () => {
  let ctx: TestContext;
  let owner: string;
  let manager: string;
  let stock: string;
  let fixture: ReturnType<typeof createAnalyticsFixture>;
  const v1 = { id: '', sku: 'SKU-rp-1' };
  const v2 = { id: '', sku: 'SKU-rp-2' };
  let agentA = '';
  let agentB = '';
  let providerId = '';
  const http = () => request(ctx.app.getHttpServer());
  const get = async <T>(path: string, as = owner): Promise<T> => (await http().get(path).set('Authorization', as).expect(HttpStatus.OK)).body as T;

  beforeAll(async () => {
    ctx = await createTestApp();
    fixture = createAnalyticsFixture(ctx.prisma, 'RP');
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await fixture.wilayas();
    providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const product = await ctx.prisma.product.create({
      data: { status: 'active', translations: { create: { locale: 'fr', title: 'Chemise', slug: 'reports-shirt' } }, variants: { create: [{ sku: v1.sku, title: 'M', price: '2500.00' }, { sku: v2.sku, title: 'L', price: '2500.00' }] } },
      include: { variants: true },
    });
    v1.id = product.variants.find((variant) => variant.sku === v1.sku)?.id ?? '';
    v2.id = product.variants.find((variant) => variant.sku === v2.sku)?.id ?? '';
    const main = await ctx.prisma.inventoryLocation.findUniqueOrThrow({ where: { code: 'MAIN' } });
    await ctx.prisma.inventoryItem.create({ data: { variantId: v1.id, locationId: main.id, onHand: EXPECTED.lowStockOnHand, lowStockThreshold: EXPECTED.lowStockThreshold } });
    await ctx.prisma.inventoryItem.create({ data: { variantId: v2.id, locationId: main.id, onHand: EXPECTED.plentyOnHand, lowStockThreshold: EXPECTED.lowStockThreshold } });

    const ownerUser = await createUser(ctx.prisma, { roleKey: 'owner', email: 'rp-owner@nuvora.test' });
    const managerUser = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'rp-manager@nuvora.test' });
    owner = bearer(await login(ctx.app, ownerUser));
    manager = bearer(await login(ctx.app, managerUser));
    stock = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'rp-stock@nuvora.test' })));
    agentA = managerUser.id;
    agentB = ownerUser.id;
    const { order } = fixture;

    // R1: two calls by A, delivered 6 October after 3 days.
    await order({
      createdAt: '2026-10-02T07:00:00Z', status: 'delivered', total: '3000.00', confirmedAt: '2026-10-02T09:00:00Z', shippedAt: '2026-10-03T10:00:00Z', deliveredAt: '2026-10-06T10:00:00Z',
      lines: [{ variantId: v1.id, sku: v1.sku, quantity: 1, lineTotal: '2500.00', unitCost: '1000.00' }],
      shipments: [{ status: 'delivered', carrierCost: '400.00', pickedUpAt: '2026-10-03T10:00:00Z', deliveredAt: '2026-10-06T10:00:00Z' }],
      calls: [{ agentId: agentA, outcome: 'no_answer', attemptNo: 1, at: '2026-10-02T08:00:00Z' }, { agentId: agentA, outcome: 'confirmed', attemptNo: TWO, at: '2026-10-02T09:00:00Z' }],
    });
    // R2: a variant deleted since (the line keeps its snapshot), delivered 5 October after 2 days.
    await order({
      createdAt: '2026-10-02T07:30:00Z', status: 'delivered', total: '2000.00', confirmedAt: '2026-10-02T09:30:00Z', shippedAt: '2026-10-03T10:00:00Z', deliveredAt: '2026-10-05T10:00:00Z',
      lines: [{ variantId: null, sku: 'SKU-gone', title: 'Ancien modèle', quantity: 1, lineTotal: '1500.00', unitCost: null }],
      shipments: [{ status: 'delivered', carrierCost: '400.00', pickedUpAt: '2026-10-03T10:00:00Z', deliveredAt: '2026-10-05T10:00:00Z' }],
      calls: [{ agentId: agentB, outcome: 'confirmed', attemptNo: 1, at: '2026-10-02T09:30:00Z' }],
    });
    // R3: refused at the door, back at the store on 12 October; its return waits for inspection.
    const refused = await order({
      createdAt: '2026-10-04T07:00:00Z', status: 'returned', total: '1800.00', wilayaId: FIXTURE_W2, confirmedAt: '2026-10-04T09:00:00Z', shippedAt: '2026-10-05T10:00:00Z', returnedAt: '2026-10-12T10:00:00Z',
      lines: [{ variantId: v1.id, sku: v1.sku, quantity: 1, lineTotal: '1500.00', unitCost: '1000.00' }],
      shipments: [{ status: 'returned_to_sender', carrierCost: '400.00', pickedUpAt: '2026-10-05T10:00:00Z', returnedAt: '2026-10-11T10:00:00Z' }],
      calls: [{ agentId: agentA, outcome: 'confirmed', attemptNo: 1, at: '2026-10-04T09:00:00Z' }],
    });
    await ctx.prisma.return.create({ data: { orderId: refused, kind: 'refusal', status: 'received', receivedAt: new Date('2026-10-12T10:00:00Z') } });
    // R4: cancelled at the call by A; one call by the system (no agent).
    await order({
      createdAt: '2026-10-06T07:00:00Z', status: 'cancelled', total: '1000.00', wilayaId: FIXTURE_W2,
      calls: [{ agentId: agentA, outcome: 'cancelled', attemptNo: 1, at: '2026-10-06T09:00:00Z' }, { agentId: null, outcome: 'no_answer', attemptNo: 1, at: '2026-10-06T08:00:00Z' }],
    });
    // R5: a callback that is due; R6 held for review; R7 shipment with an unknown outcome.
    await order({ createdAt: '2026-10-07T07:00:00Z', status: 'awaiting_confirmation', total: '1000.00', wilayaId: FIXTURE_W2, callbackAt: '2026-10-08T07:00:00Z' });
    await order({ createdAt: '2026-10-08T07:00:00Z', status: 'awaiting_confirmation', confirmationStatus: 'manual_review', total: '1000.00', wilayaId: FIXTURE_W2 });
    await order({ createdAt: '2026-10-09T07:00:00Z', status: 'confirmed', total: '1000.00', wilayaId: FIXTURE_W2, confirmedAt: '2026-10-09T09:00:00Z', shipments: [{ status: 'creation_unknown', carrierCost: null }] });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.shipment.deleteMany();
    await fixture.cleanWilayas();
    await ctx.app.close();
  });

  it('sales: one row per Algiers day; placed, confirmed, delivered and refused on the day they happened', async () => {
    const { rows } = await get<Report<SalesReportRow>>(`/api/reports/sales?${PERIOD}`);
    expect(rows).toHaveLength(PERIOD_DAYS);
    const day = (date: string) => rows.find((row) => row.date === date);
    expect(day('2026-10-02')).toEqual({ date: '2026-10-02', placed: TWO, confirmed: TWO, delivered: 0, deliveredMoney: '0.00', refusedOrReturned: 0 });
    expect(day('2026-10-05')).toMatchObject({ delivered: 1, deliveredMoney: '2000.00' });
    expect(day('2026-10-06')).toMatchObject({ placed: 1, delivered: 1, deliveredMoney: '3000.00' });
    expect(day('2026-10-12')).toMatchObject({ refusedOrReturned: 1 });
    expect(day('2026-10-20')).toEqual({ date: '2026-10-20', placed: 0, confirmed: 0, delivered: 0, deliveredMoney: '0.00', refusedOrReturned: 0 });
  });

  it('products: placed and delivered units, return rate, a deleted variant named from the order line; margin only with reports.financial', async () => {
    const asOwner = await get<Report<ProductsReportRow>>(`/api/reports/products?${PERIOD}`);
    expect(asOwner.rows).toEqual([
      { variantId: v1.id, title: 'Chemise', sku: v1.sku, placedUnits: EXPECTED.v1PlacedUnits, deliveredUnits: 1, deliveredMoney: '2500.00', returnRate: 0, margin: '1500.00' },
      { variantId: null, title: 'Ancien modèle', sku: 'SKU-gone', placedUnits: 1, deliveredUnits: 1, deliveredMoney: '1500.00', returnRate: 0, margin: null },
    ]);
    const asManager = await get<Report<ProductsReportRow>>(`/api/reports/products?${PERIOD}`, manager);
    expect(asManager.rows.every((row) => row.margin === null)).toBe(true);
  });

  it('wilayas: confirmation and delivery rates, delivered money, average delivery days', async () => {
    const { rows } = await get<Report<WilayasReportRow>>(`/api/reports/wilayas?${PERIOD}`);
    expect(rows.find((row) => row.wilayaId === FIXTURE_W1)).toEqual({
      wilayaId: FIXTURE_W1, name: 'Wilaya A', placed: EXPECTED.w1Placed, confirmationRate: 1, deliveryRate: 1, deliveredMoney: EXPECTED.w1Money, averageDeliveryDays: EXPECTED.w1AverageDays,
    });
    const w2 = rows.find((row) => row.wilayaId === FIXTURE_W2);
    expect(w2).toMatchObject({ placed: EXPECTED.w2Placed, deliveryRate: 0, deliveredMoney: '0.00', averageDeliveryDays: null });
    expect(w2?.confirmationRate).toBeCloseTo(EXPECTED.w2ConfirmationRate);
  });

  it('confirmation team: per member, and calls without a member in one "unassigned" row', async () => {
    const { rows } = await get<Report<ConfirmationReportRow>>(`/api/reports/confirmation?${PERIOD}`);
    const a = rows.find((row) => row.staffId === agentA);
    expect(a).toMatchObject({ calls: EXPECTED.agentACalls, confirmed: EXPECTED.agentAConfirmed, cancelled: 1, noAnswer: 1, averageAttemptsPerConfirmed: EXPECTED.agentAAverageAttempts });
    expect(a?.confirmationRate).toBeCloseTo(EXPECTED.agentARate);
    expect(rows.find((row) => row.staffId === agentB)).toMatchObject({ calls: 1, confirmed: 1, confirmationRate: 1, averageAttemptsPerConfirmed: 1 });
    expect(rows.find((row) => row.staffId === null)).toEqual({ staffId: null, staffName: null, calls: 1, confirmed: 0, cancelled: 0, noAnswer: 1, confirmationRate: null, averageAttemptsPerConfirmed: null });
  });

  it('carriers: shipments handed over in the period, delivery rate and average days to deliver', async () => {
    const { rows } = await get<Report<CarriersReportRow>>(`/api/reports/carriers?${PERIOD}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ providerId, shipped: EXPECTED.carrierShipped, delivered: EXPECTED.carrierDelivered, refusedOrReturned: 1, averageDeliveryDays: EXPECTED.carrierAverageDays });
    expect(rows[0]?.name).toEqual(expect.any(String));
    expect(rows[0]?.deliveryRate).toBeCloseTo(EXPECTED.carrierRate);
  });

  it('CSV export: text/csv, header row, one line per row', async () => {
    const response = await http().get(`/api/reports/sales?${PERIOD}&format=csv`).set('Authorization', owner).expect(HttpStatus.OK);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('report-sales-2026-10-01-2026-10-30.csv');
    const lines = response.text.replace('﻿', '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('date,placed,confirmed,delivered,delivered_money,refused_or_returned');
    expect(lines).toHaveLength(PERIOD_DAYS + 1);
    const attribution = await http().get('/api/reports/attribution?from=2026-10-01T00:00:00Z&to=2026-10-31T00:00:00Z&format=csv').set('Authorization', owner).expect(HttpStatus.OK);
    expect(attribution.headers['content-type']).toContain('text/csv');
    expect(attribution.text.replace('﻿', '').split('\r\n')[0]).toBe('source,medium,campaign,orders,confirmed,delivered,returned,cancelled,delivered_revenue');
  });

  it('attention: counts now, each only for staff who handle it', async () => {
    expect(await get<AttentionCounts>('/api/analytics/attention')).toEqual({ awaitingConfirmation: 1, callbacksDue: 1, heldForReview: 1, unknownShipments: 1, returnsToProcess: 1, lowStock: 1 });
    expect(await get<AttentionCounts>('/api/analytics/attention', stock)).toEqual({ heldForReview: 1, unknownShipments: 1, returnsToProcess: 1, lowStock: 1 });
  });

  it('unknown report → 404', async () => {
    await http().get(`/api/reports/unknown?${PERIOD}`).set('Authorization', owner).expect(HttpStatus.NOT_FOUND);
  });
});
