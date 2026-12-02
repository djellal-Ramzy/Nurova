import { HttpStatus } from '@nestjs/common';
import type { OrderTrackingView } from '@nuvora/contracts';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext, type PlacedOrder } from '../src/modules/orders/order-creation.service.js';
import { MAX_FAILURES_PER_IP, MAX_FAILURES_PER_ORDER } from '../src/modules/orders/order-tracking.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 90;
const COMMUNE_ID = 9001;
const STOCK = 20;
const ONE_SECOND_MS = 1000;
const ONE_MINUTE_MS = 60_000;
const TWO = 2;
const LOCK_WINDOW_MS = 3_600_000;
const UNKNOWN_ORDER_BASE = 900_000;
const PHONE = '0555 88 11 22';
const ALT_PHONE = '0661 88 33 44';
const WRONG_PHONE = '0770 00 00 01';
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.9', userAgent: 'test-agent' };

/** POST /api/track: order number + phone → limited view, with brute-force limits. */
describe('Order tracking (e2e)', () => {
  let ctx: TestContext;
  let placed: PlacedOrder;
  let providerId: string;
  const http = () => request(ctx.app.getHttpServer());
  const track = (orderNumber: string, phone: string) => http().post('/api/track').send({ orderNumber, phone });

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.orderLookupAttempt.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test suivi', nameAr: 'تتبع' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Suivi centre', nameAr: 'مركز' } });
    providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true } })).id;
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, communeId: null, externalCode: String(WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00', source: 'manual' } });
    const product = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'tracking-shirt' } },
        variants: { create: { sku: 'SKU-tracking', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    const variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
    placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'ar',
        customer: { fullName: 'Amina Benali', phone: PHONE, phoneAlt: ALT_PHONE },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 200 logements, bloc B' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.orderLookupAttempt.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  it('limited view has no address line, name, commune or full phone', async () => {
    const response = await track(placed.orderNumber, '+213 555 88 11 22').expect(HttpStatus.OK);
    const view = response.body as OrderTrackingView;
    expect(view).toMatchObject({
      orderNumber: placed.orderNumber,
      status: 'awaiting_confirmation',
      wilayaName: 'Test suivi',
      maskedPhone: '+213 ••••••• 22',
      deliveryMode: 'home',
      total: '3100.00',
      codAmount: '3100.00',
      items: [{ title: 'قميص', quantity: 1, lineTotal: '2500.00' }],
      timeline: [{ status: 'awaiting_confirmation' }],
      shipment: null,
    });
    const text = JSON.stringify(view);
    ['Cité 200', 'Amina', 'Suivi centre', '555881122', '661883344'].forEach((secret) => expect(text).not.toContain(secret));
    // The second phone on the order works too; the lookup is recorded as a success.
    await track(placed.orderNumber, ALT_PHONE).expect(HttpStatus.OK);
    expect(await ctx.prisma.orderLookupAttempt.count({ where: { success: true } })).toBe(TWO);
  });

  it('identical responses for unknown order and wrong phone', async () => {
    const wrongPhone = await track(placed.orderNumber, WRONG_PHONE).expect(HttpStatus.NOT_FOUND);
    const unknownOrder = await track('NV-2026-999999', PHONE).expect(HttpStatus.NOT_FOUND);
    const garbage = await track('hello', 'not a phone').expect(HttpStatus.NOT_FOUND);
    expect(unknownOrder.body).toEqual(wrongPhone.body);
    expect(garbage.body).toEqual(wrongPhone.body);
    expect(wrongPhone.body).toMatchObject({ code: 'order_not_found' });
    // Order numbers and IPs are stored hashed only.
    const attempts = await ctx.prisma.orderLookupAttempt.findMany();
    expect(JSON.stringify(attempts, (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value))).not.toContain(placed.orderNumber);
    expect(attempts.every((attempt) => attempt.ipHash !== null && !attempt.ipHash.includes('127.0.0.1'))).toBe(true);
  });

  it(`${MAX_FAILURES_PER_ORDER + 1}th failure → 429, even with the right phone, and the lock is audited once`, async () => {
    await Array.from({ length: MAX_FAILURES_PER_ORDER }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await track(placed.orderNumber, WRONG_PHONE).expect(HttpStatus.NOT_FOUND);
    }, Promise.resolve());
    const locked = await track(placed.orderNumber, WRONG_PHONE).expect(HttpStatus.TOO_MANY_REQUESTS);
    expect(locked.body).toMatchObject({ code: 'too_many_lookups' });
    await track(placed.orderNumber, PHONE).expect(HttpStatus.TOO_MANY_REQUESTS);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'order.lookup_locked' } })).toBe(1);

    // Another order is not locked by this one.
    await track('NV-2026-999998', PHONE).expect(HttpStatus.NOT_FOUND);

    // An hour later the order number can be looked up again.
    await ctx.prisma.orderLookupAttempt.updateMany({ data: { createdAt: new Date(Date.now() - LOCK_WINDOW_MS - ONE_MINUTE_MS) } });
    await track(placed.orderNumber, PHONE).expect(HttpStatus.OK);
  });

  it(`${MAX_FAILURES_PER_IP} failures from one IP lock that IP for every order number`, async () => {
    await Array.from({ length: MAX_FAILURES_PER_IP }).reduce<Promise<void>>(async (previous, _value, index) => {
      await previous;
      await track(`NV-2026-${String(UNKNOWN_ORDER_BASE + index)}`, PHONE).expect(HttpStatus.NOT_FOUND);
    }, Promise.resolve());
    await track(placed.orderNumber, PHONE).expect(HttpStatus.TOO_MANY_REQUESTS);
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'order.lookup_locked' } });
    expect(audit.after).toMatchObject({ lockedBy: ['ip'] });
  });

  it('manual shipment shows carrier name, tracking number and link, and its events', async () => {
    const shipment = await ctx.prisma.shipment.create({
      data: {
        orderId: placed.orderId,
        providerId,
        deliveryMode: 'home',
        status: 'in_transit',
        createdVia: 'manual',
        carrierName: 'Livreur Express Oran',
        trackingNumber: 'LEO-4471',
        trackingUrl: 'https://track.example.dz/LEO-4471',
        carrierCost: '450.00',
        idempotencyKey: `shipment:manual:${placed.orderId}`,
      },
    });
    await ctx.prisma.shipmentEvent.createMany({
      data: [
        { shipmentId: shipment.id, status: 'handed_over', occurredAt: new Date(Date.now() - TWO * ONE_MINUTE_MS), source: 'manual', rawStatus: 'Remis', payload: { agent: 'Karim' } },
        { shipmentId: shipment.id, status: 'in_transit', occurredAt: new Date(Date.now() - ONE_MINUTE_MS), source: 'manual', location: 'Hub Oran' },
      ],
    });
    // A cancelled earlier attempt is not the parcel.
    await ctx.prisma.shipment.create({ data: { orderId: placed.orderId, providerId, deliveryMode: 'home', status: 'cancelled', trackingNumber: 'OLD-1', idempotencyKey: `shipment:old:${placed.orderId}` } });

    const view = (await track(placed.orderNumber, PHONE).expect(HttpStatus.OK)).body as OrderTrackingView;
    expect(view.shipment).toEqual({
      carrierName: 'Livreur Express Oran',
      trackingNumber: 'LEO-4471',
      trackingUrl: 'https://track.example.dz/LEO-4471',
      status: 'in_transit',
      events: [
        { status: 'handed_over', at: expect.any(String), location: null },
        { status: 'in_transit', at: expect.any(String), location: 'Hub Oran' },
      ],
    });
    const text = JSON.stringify(view);
    ['450.00', 'Karim', 'Remis', 'OLD-1'].forEach((secret) => expect(text).not.toContain(secret));
  });

  it('an API shipment without a carrier name shows the provider name', async () => {
    await ctx.prisma.shipment.create({ data: { orderId: placed.orderId, providerId, deliveryMode: 'home', status: 'created', trackingNumber: 'YAL-1', idempotencyKey: `shipment:api:${placed.orderId}` } });
    const view = (await track(placed.orderNumber, PHONE).expect(HttpStatus.OK)).body as OrderTrackingView;
    expect(view.shipment).toMatchObject({ carrierName: 'Yalidine Express', trackingNumber: 'YAL-1', trackingUrl: null, events: [] });
  });
});
