import { HttpStatus } from '@nestjs/common';
import type { AdminOrderDetail, ReturnsPage, ReturnView, ShipmentView } from '@nuvora/contracts';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext } from '../src/modules/orders/order-creation.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 85;
const COMMUNE_ID = 8501;
const STOCK = 10;
const ONE_SECOND_MS = 1000;
const PHONE_SUFFIX_DIGITS = 4;
const TWO = 2;
/** Lines (and audited steps) of the test order: A, B and C. */
const THREE = 3;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.18', userAgent: 'test-agent' };
const SKUS = ['A', 'B', 'C'] as const;
type Sku = (typeof SKUS)[number];

/** Returns: receive, inspect, approve; stock moves only at approval (task F1). */
describe('Returns (e2e)', () => {
  let ctx: TestContext;
  let variants: Record<Sku, string>;
  let manager: string;
  let stockKeeper: string;
  let phoneSequence = 0;
  let trackingSequence = 0;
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
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test retours', nameAr: 'مرتجعات' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Retours centre', nameAr: 'مركز' } });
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
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'returns-shirt' } },
        variants: { create: SKUS.map((sku) => ({ sku: `SKU-ret-${sku}`, title: `Size ${sku}`, price: '2500.00' })) },
      },
      include: { variants: true },
    });
    variants = Object.fromEntries(SKUS.map((sku) => [sku, product.variants.find((variant) => variant.sku === `SKU-ret-${sku}`)?.id ?? ''])) as Record<Sku, string>;
    await Promise.all(SKUS.map((sku) => ctx.app.get(InventoryService).adjust({ variantId: variants[sku], reason: 'received', delta: STOCK, actorId: null })));
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'returns@nuvora.test' })));
    stockKeeper = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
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

  /** A×2, B×1, C×1, shipped by hand, then brought to `outcome` by the carrier. */
  const shippedOrder = async (outcome: 'returning' | 'delivered'): Promise<string> => {
    phoneSequence += 1;
    trackingSequence += 1;
    const placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId: variants.A, quantity: TWO }, { variantId: variants.B, quantity: 1 }, { variantId: variants.C, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 48 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 700 logements, bloc G' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    await ctx.app.get(OrderTransitionService).apply({ orderId: placed.orderId, action: 'confirm', actor: { type: 'system' } });
    const shipment = (await http().post(`/api/orders/${placed.orderId}/shipments/manual`).set('Authorization', manager).send({ trackingNumber: `RET-${trackingSequence}` }).expect(HttpStatus.CREATED)).body as ShipmentView;
    const update = outcome === 'returning' ? { status: 'returning', reasonCode: 'refused' } : { status: 'delivered' };
    await http().post(`/api/shipments/${shipment.id}/status`).set('Authorization', manager).send(update).expect(HttpStatus.OK);
    return placed.orderId;
  };

  const orderStatus = async (orderId: string) => (await ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } })).status;
  const mainOnHand = async (sku: Sku) => (await ctx.app.get(InventoryService).levels([variants[sku]])).get(variants[sku])?.onHand;
  const damagedOnHand = async (sku: Sku) =>
    (await ctx.prisma.inventoryItem.findFirst({ where: { variantId: variants[sku], location: { code: 'DAMAGED' } }, select: { onHand: true } }))?.onHand ?? 0;
  const restockMovements = () => ctx.prisma.stockMovement.count({ where: { reason: 'return_restock' } });
  const lineOf = (view: ReturnView, sku: Sku) => view.items.find((item) => item.variantId === variants[sku])?.id ?? '';

  const createReturn = (orderId: string, body: object = {}) => http().post(`/api/orders/${orderId}/returns`).set('Authorization', manager).send(body);
  const receive = (id: string) => http().post(`/api/returns/${id}/receive`).set('Authorization', manager).send({});
  const inspect = (id: string, items: { id: string; condition: string }[]) => http().post(`/api/returns/${id}/inspect`).set('Authorization', manager).send({ items });
  const approve = (id: string, as = stockKeeper) => http().post(`/api/returns/${id}/approve`).set('Authorization', as).send({});

  /** reserved == sum of active reservations, for every variant (spec §11). */
  const expectInvariants = async (): Promise<void> => {
    const items = await ctx.prisma.inventoryItem.findMany({ where: { location: { code: 'MAIN' } }, select: { variantId: true, reserved: true, onHand: true } });
    await Promise.all(
      items.map(async (item) => {
        const { _sum } = await ctx.prisma.stockReservation.aggregate({ where: { variantId: item.variantId, status: 'active' }, _sum: { quantity: true } });
        expect(item.reserved).toBe(_sum.quantity ?? 0);
        expect(item.onHand).toBeGreaterThanOrEqual(item.reserved);
      }),
    );
  };

  /** A refused parcel back at the store and inspected: A sellable, B damaged, C missing. */
  const inspectedRefusal = async (): Promise<{ orderId: string; view: ReturnView }> => {
    const orderId = await shippedOrder('returning');
    const created = (await createReturn(orderId).expect(HttpStatus.CREATED)).body as ReturnView;
    await receive(created.id).expect(HttpStatus.OK);
    const view = (await inspect(created.id, [
      { id: lineOf(created, 'A'), condition: 'sellable' },
      { id: lineOf(created, 'B'), condition: 'damaged' },
      { id: lineOf(created, 'C'), condition: 'missing' },
    ]).expect(HttpStatus.OK)).body as ReturnView;
    return { orderId, view };
  };

  it('no stock movement before approval (refused parcel received and inspected; T14 on reception)', async () => {
    const orderId = await shippedOrder('returning');
    expect(await mainOnHand('A')).toBe(STOCK - TWO);

    const created = (await createReturn(orderId).expect(HttpStatus.CREATED)).body as ReturnView;
    expect(created).toMatchObject({ kind: 'refusal', status: 'announced', reason: 'refused' });
    expect(created.items.map((item) => item.quantity).toSorted((left, right) => left - right)).toEqual([1, 1, TWO]);
    expect((await createReturn(orderId).expect(HttpStatus.CONFLICT)).body.code).toBe('return_exists');

    const received = (await receive(created.id).expect(HttpStatus.OK)).body as ReturnView;
    expect(received).toMatchObject({ status: 'received', orderStatus: 'returned' });
    const view = (await inspect(created.id, received.items.map((item) => ({ id: item.id, condition: 'sellable' }))).expect(HttpStatus.OK)).body as ReturnView;
    expect(view.status).toBe('inspected');

    expect(await restockMovements()).toBe(0);
    expect(await mainOnHand('A')).toBe(STOCK - TWO);
    expect(await orderStatus(orderId)).toBe('returned');
    expect(await ctx.prisma.auditLog.count({ where: { entityId: created.id, action: { in: ['return.created', 'return.received', 'return.inspected'] } } })).toBe(THREE);
    await expectInvariants();
  });

  it('approval: sellable → MAIN, damaged → DAMAGED, missing → no movement; approver needs inventory.adjust', async () => {
    const { view } = await inspectedRefusal();

    expect((await approve(view.id, manager).expect(HttpStatus.FORBIDDEN)).body).toBeDefined();
    const approved = (await approve(view.id).expect(HttpStatus.OK)).body as ReturnView;
    expect(approved).toMatchObject({ status: 'restocked', approvedByName: expect.any(String) });
    expect(approved.items.map((item) => [item.condition, item.disposition].join(':')).toSorted((left, right) => left.localeCompare(right))).toEqual(['damaged:damaged_stock', 'missing:write_off', 'sellable:restock']);

    expect(await mainOnHand('A')).toBe(STOCK);
    expect(await mainOnHand('B')).toBe(STOCK - 1);
    expect(await damagedOnHand('B')).toBe(1);
    expect(await mainOnHand('C')).toBe(STOCK - 1);
    expect(await damagedOnHand('C')).toBe(0);
    const movements = await ctx.prisma.stockMovement.findMany({ where: { reason: 'return_restock' }, select: { variantId: true, delta: true, referenceType: true, referenceId: true } });
    expect(movements).toHaveLength(TWO);
    expect(movements.every((movement) => movement.referenceType === 'return' && movement.referenceId === view.id)).toBe(true);
    await expectInvariants();
  });

  it('approval happens once: a second (or concurrent) approval moves nothing more', async () => {
    const { view } = await inspectedRefusal();

    const [first, second] = await Promise.all([approve(view.id), approve(view.id)]);
    expect([first.status, second.status].toSorted((left, right) => left - right)).toEqual([HttpStatus.OK, HttpStatus.CONFLICT]);
    expect((await approve(view.id).expect(HttpStatus.CONFLICT)).body.code).toBe('not_inspected');
    expect(await restockMovements()).toBe(TWO);
    expect(await mainOnHand('A')).toBe(STOCK);
    await expectInvariants();
  });

  it('everything missing → written off, no movement', async () => {
    const orderId = await shippedOrder('returning');
    const created = (await createReturn(orderId).expect(HttpStatus.CREATED)).body as ReturnView;
    await receive(created.id).expect(HttpStatus.OK);
    await inspect(created.id, created.items.map((item) => ({ id: item.id, condition: 'missing' }))).expect(HttpStatus.OK);

    expect(((await approve(created.id).expect(HttpStatus.OK)).body as ReturnView).status).toBe('written_off');
    expect(await restockMovements()).toBe(0);
  });

  it('steps in order: no inspection before reception, every line inspected, no approval before inspection', async () => {
    const orderId = await shippedOrder('returning');
    const created = (await createReturn(orderId).expect(HttpStatus.CREATED)).body as ReturnView;

    expect((await inspect(created.id, created.items.map((item) => ({ id: item.id, condition: 'sellable' }))).expect(HttpStatus.CONFLICT)).body.code).toBe('not_received');
    expect((await approve(created.id).expect(HttpStatus.CONFLICT)).body.code).toBe('not_inspected');
    await receive(created.id).expect(HttpStatus.OK);
    expect((await receive(created.id).expect(HttpStatus.CONFLICT)).body.code).toBe('already_received');
    const partial = await inspect(created.id, [{ id: lineOf(created, 'A'), condition: 'sellable' }]).expect(HttpStatus.BAD_REQUEST);
    expect(partial.body.code).toBe('inspection_incomplete');
  });

  it('partial customer return keeps the order delivered; the last units make it returned (T15)', async () => {
    const orderId = await shippedOrder('delivered');
    const orderItems = await ctx.prisma.orderItem.findMany({ where: { orderId }, select: { id: true, variantId: true } });
    const itemOf = (sku: Sku) => orderItems.find((item) => item.variantId === variants[sku])?.id ?? '';

    expect((await createReturn(orderId, { items: [{ orderItemId: itemOf('A'), quantity: 1 }] }).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('reason_required');
    expect((await createReturn(orderId, { reason: 'changed_mind', items: [{ orderItemId: itemOf('A'), quantity: THREE }] }).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('quantity_too_high');
    const first = (await createReturn(orderId, { reason: 'changed_mind', items: [{ orderItemId: itemOf('A'), quantity: 1 }] }).expect(HttpStatus.CREATED)).body as ReturnView;
    expect(first.kind).toBe('customer_return');
    await receive(first.id).expect(HttpStatus.OK);
    expect(await orderStatus(orderId)).toBe('delivered');
    await inspect(first.id, [{ id: first.items[0]?.id ?? '', condition: 'sellable' }]).expect(HttpStatus.OK);
    await approve(first.id).expect(HttpStatus.OK);
    expect(await mainOnHand('A')).toBe(STOCK - 1);
    expect(await orderStatus(orderId)).toBe('delivered');

    // What is left: A×1 (A×2 would exceed what was delivered and not yet returned), B, C.
    expect((await createReturn(orderId, { reason: 'wrong_item', items: [{ orderItemId: itemOf('A'), quantity: TWO }] }).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('quantity_too_high');
    const rest = (await createReturn(orderId, { reason: 'wrong_item', items: SKUS.map((sku) => ({ orderItemId: itemOf(sku), quantity: 1 })) }).expect(HttpStatus.CREATED)).body as ReturnView;
    await receive(rest.id).expect(HttpStatus.OK);
    expect(await orderStatus(orderId)).toBe('returned');
    await expectInvariants();
  });

  it('order page: "record a return" instead of "mark returned"; the direct transition is refused', async () => {
    const orderId = await shippedOrder('returning');
    const detail = (await http().get(`/api/orders/${orderId}`).set('Authorization', manager).expect(HttpStatus.OK)).body as AdminOrderDetail;
    expect(detail.allowedActions).not.toContain('mark_returned');
    expect(detail).toMatchObject({ returnable: true, returns: [] });
    const refused = await http().post(`/api/orders/${orderId}/transitions`).set('Authorization', manager).send({ action: 'mark_returned', expectedVersion: detail.version }).expect(HttpStatus.CONFLICT);
    expect(refused.body.code).toBe('use_returns');

    const created = (await createReturn(orderId).expect(HttpStatus.CREATED)).body as ReturnView;
    const after = (await http().get(`/api/orders/${orderId}`).set('Authorization', manager).expect(HttpStatus.OK)).body as AdminOrderDetail;
    expect(after).toMatchObject({ returnable: false, returns: [expect.objectContaining({ id: created.id, kind: 'refusal', status: 'announced' })] });
    expect((await http().get(`/api/orders/${orderId}`).set('Authorization', stockKeeper).expect(HttpStatus.OK)).body).toMatchObject({ returnable: false });
  });

  it('only shipped orders: a confirmed order cannot have a return; list and detail for staff', async () => {
    phoneSequence += 1;
    const placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId: variants.A, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 49 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 700 logements, bloc G' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    expect((await createReturn(placed.orderId).expect(HttpStatus.CONFLICT)).body.code).toBe('order_not_returnable');

    const { view } = await inspectedRefusal();
    const open = (await http().get('/api/returns?status=open').set('Authorization', manager).expect(HttpStatus.OK)).body as ReturnsPage;
    expect(open).toMatchObject({ total: 1, items: [expect.objectContaining({ id: view.id, status: 'inspected', itemCount: THREE })] });
    await approve(view.id).expect(HttpStatus.OK);
    expect(((await http().get('/api/returns?status=open').set('Authorization', manager).expect(HttpStatus.OK)).body as ReturnsPage).total).toBe(0);
    const detail = (await http().get(`/api/returns/${view.id}`).set('Authorization', stockKeeper).expect(HttpStatus.OK)).body as ReturnView;
    expect(detail).toMatchObject({ id: view.id, status: 'restocked' });
    expect(detail.items[0]).toMatchObject({ sku: expect.stringContaining('SKU-ret-'), title: expect.any(String) });
  });
});
