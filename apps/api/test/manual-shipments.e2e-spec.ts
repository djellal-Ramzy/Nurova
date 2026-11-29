import { HttpStatus } from '@nestjs/common';
import type { ShipmentView } from '@nuvora/contracts';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext } from '../src/modules/orders/order-creation.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 82;
const COMMUNE_ID = 8201;
const STOCK = 10;
const ONE_SECOND_MS = 1000;
const ONE_HOUR_MS = 3_600_000;
const PHONE_SUFFIX_DIGITS = 4;
const STATUS_UPDATES = 4;
const TWO = 2;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.16', userAgent: 'test-agent' };

/** Shipments followed by hand: recording, status updates, stock committed once (task E2). */
describe('Manual shipments (e2e)', () => {
  let ctx: TestContext;
  let variantId: string;
  let manager: string;
  let phoneSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test manuel', nameAr: 'يدوي' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Manuel centre', nameAr: 'مركز' } });
    const providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true } })).id;
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, communeId: null, externalCode: String(WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00', source: 'manual' } });
    const product = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'manual-shirt' } },
        variants: { create: { sku: 'SKU-manual', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'manual@nuvora.test' })));
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  const confirmedOrder = async (): Promise<string> => {
    phoneSequence += 1;
    const placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 46 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 500 logements, bloc E' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    await ctx.app.get(OrderTransitionService).apply({ orderId: placed.orderId, action: 'confirm', actor: { type: 'system' } });
    return placed.orderId;
  };

  const record = (orderId: string, body: object, as = manager) => http().post(`/api/orders/${orderId}/shipments/manual`).set('Authorization', as).send(body);
  const status = (shipmentId: string, body: object) => http().post(`/api/shipments/${shipmentId}/status`).set('Authorization', manager).send(body);
  const orderOf = (orderId: string) => ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, paymentStatus: true } });
  const stock = async () => (await ctx.app.get(InventoryService).levels([variantId])).get(variantId);
  const sales = (orderId: string) => ctx.prisma.stockMovement.count({ where: { referenceId: orderId, reason: 'sale' } });

  it('manual shipment → ready_to_ship, tracking link from the template, audited', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await record(orderId, { carrierName: 'Coursier Hamid', trackingNumber: 'AB 123', trackingUrl: 'https://carrier.example/track?n={tracking}' }).expect(HttpStatus.CREATED)).body as ShipmentView;

    expect(shipment).toMatchObject({ status: 'created', createdVia: 'manual', trackingNumber: 'AB 123', trackingUrl: 'https://carrier.example/track?n=AB%20123', providerName: 'Coursier Hamid', attempt: 1 });
    expect((await orderOf(orderId)).status).toBe('ready_to_ship');
    expect(await stock()).toMatchObject({ onHand: STOCK, reserved: 1 });
    expect(await ctx.prisma.shipmentEvent.count({ where: { shipmentId: shipment.id, status: 'created', source: 'manual' } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipment.manual_recorded', entityId: shipment.id } })).toBe(1);
  });

  it('manual handed_over commits stock once, then the order follows to delivered', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await record(orderId, { trackingNumber: 'HO-1' }).expect(HttpStatus.CREATED)).body as ShipmentView;

    expect((await status(shipment.id, { status: 'handed_over' }).expect(HttpStatus.OK)).body.status).toBe('handed_over');
    expect((await orderOf(orderId)).status).toBe('shipped');
    expect(await stock()).toMatchObject({ onHand: STOCK - 1, reserved: 0 });
    expect(await sales(orderId)).toBe(1);

    await status(shipment.id, { status: 'in_transit' }).expect(HttpStatus.OK);
    await status(shipment.id, { status: 'out_for_delivery' }).expect(HttpStatus.OK);
    await status(shipment.id, { status: 'delivered', note: 'Paid in cash' }).expect(HttpStatus.OK);
    expect(await orderOf(orderId)).toMatchObject({ status: 'delivered', paymentStatus: 'collected' });
    expect(await stock()).toMatchObject({ onHand: STOCK - 1, reserved: 0 });
    expect(await sales(orderId)).toBe(1);
    expect((await ctx.prisma.shipment.findUniqueOrThrow({ where: { id: shipment.id } })).deliveredAt).not.toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipment.status_recorded', entityId: shipment.id } })).toBe(STATUS_UPDATES);
  });

  it('"delivered" straight after recording: shipped then delivered in order, one stock commit', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await record(orderId, { trackingNumber: 'DL-1' }).expect(HttpStatus.CREATED)).body as ShipmentView;

    await status(shipment.id, { status: 'delivered' }).expect(HttpStatus.OK);
    expect((await orderOf(orderId)).status).toBe('delivered');
    expect(await sales(orderId)).toBe(1);
    const history = await ctx.prisma.orderStatusHistory.findMany({ where: { orderId, field: 'status' }, orderBy: { id: 'asc' }, select: { toValue: true, source: true } });
    expect(history.slice(-TWO)).toEqual([
      { toValue: 'shipped', source: 'carrier' },
      { toValue: 'delivered', source: 'carrier' },
    ]);
  });

  it('invalid status sequence refused, nothing changed', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await record(orderId, { trackingNumber: 'SQ-1' }).expect(HttpStatus.CREATED)).body as ShipmentView;

    expect((await status(shipment.id, { status: 'returned_to_sender' }).expect(HttpStatus.CONFLICT)).body.code).toBe('invalid_status_sequence');
    await status(shipment.id, { status: 'delivered' }).expect(HttpStatus.OK);
    expect((await status(shipment.id, { status: 'out_for_delivery' }).expect(HttpStatus.CONFLICT)).body.code).toBe('invalid_status_sequence');
    expect((await status(shipment.id, { status: 'returning' }).expect(HttpStatus.CONFLICT)).body.code).toBe('invalid_status_sequence');
    await status(shipment.id, { status: 'cancelled' }).expect(HttpStatus.BAD_REQUEST);
    expect((await orderOf(orderId)).status).toBe('delivered');
    expect(await sales(orderId)).toBe(1);
  });

  it('a refused parcel comes back: returning with the reason, then returned to sender', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await record(orderId, { trackingNumber: 'RT-1' }).expect(HttpStatus.CREATED)).body as ShipmentView;
    await status(shipment.id, { status: 'out_for_delivery' }).expect(HttpStatus.OK);

    await status(shipment.id, { status: 'returning', reasonCode: 'refused' }).expect(HttpStatus.OK);
    expect(await orderOf(orderId)).toMatchObject({ status: 'returning', paymentStatus: 'failed' });
    const last = await ctx.prisma.orderStatusHistory.findFirstOrThrow({ where: { orderId, field: 'status' }, orderBy: { id: 'desc' } });
    expect(last).toMatchObject({ toValue: 'returning', reasonCode: 'refused' });

    await status(shipment.id, { status: 'returned_to_sender' }).expect(HttpStatus.OK);
    // Back at the store is the shipment's news; receiving it (T14) is a staff step with inspection.
    expect((await orderOf(orderId)).status).toBe('returning');
  });

  it('refusals: one live shipment, tracking reused, http link, future time, permission', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await record(orderId, { trackingNumber: 'RF-1' }).expect(HttpStatus.CREATED)).body as ShipmentView;
    expect((await record(orderId, { trackingNumber: 'RF-2' }).expect(HttpStatus.CONFLICT)).body.code).toBe('live_shipment');

    const other = await confirmedOrder();
    expect((await record(other, { trackingNumber: 'RF-1' }).expect(HttpStatus.CONFLICT)).body.code).toBe('tracking_taken');
    expect((await record(other, { trackingNumber: 'RF-3', trackingUrl: 'http://carrier.example/{tracking}' }).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('invalid_tracking_url');
    await status(shipment.id, { status: 'handed_over', occurredAt: new Date(Date.now() + ONE_HOUR_MS).toISOString() }).expect(HttpStatus.BAD_REQUEST);

    const viewer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'viewer@nuvora.test' })));
    await record(other, { trackingNumber: 'RF-4' }, viewer).expect(HttpStatus.FORBIDDEN);
    expect(await ctx.prisma.shipment.count({ where: { orderId: other } })).toBe(0);
  });

  it('cancelling a manual shipment needs no provider call and releases the stock', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await record(orderId, { trackingNumber: 'CX-1' }).expect(HttpStatus.CREATED)).body as ShipmentView;

    await http().post(`/api/shipments/${shipment.id}/cancel`).set('Authorization', manager).send({ reasonCode: 'customer_request' }).expect(HttpStatus.OK);
    expect((await orderOf(orderId)).status).toBe('cancelled');
    expect(await stock()).toMatchObject({ onHand: STOCK, reserved: 0 });
  });
});
