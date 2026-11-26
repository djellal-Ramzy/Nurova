import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const CONCURRENT_ADJUSTMENTS = 10;
/** Not an official code (1-58), and not the id other suites use as unknown (99). */
const TEST_WILAYA_ID = 90;
/** A wilaya only the reservation tests use; the reference data may be empty. */
const TEST_WILAYA = { id: TEST_WILAYA_ID, code: String(TEST_WILAYA_ID), nameFr: 'Test', nameAr: 'اختبار' };

const DELIVERY = 12;
const DAMAGED = 2;
const SMALL_STOCK = 3;
const TOO_MANY = SMALL_STOCK + 1;
const COUNTED_BEFORE = 7;
const COUNTED_AFTER = 4;
const THRESHOLD = 3;
const RECEIVED_FOR_ORDERS = 5;
const FIRST_ORDER_QTY = 2;
const SECOND_ORDER_QTY = 1;
const BACKORDER_REQUEST = 3;

/** Stock only changes through InventoryService, and every change leaves a movement. */
describe('Inventory (e2e)', () => {
  let ctx: TestContext;
  let inventory: InventoryService;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    inventory = ctx.app.get(InventoryService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
  });

  afterAll(async () => {
    // Reference data survives resets: another suite treats this id as unknown.
    await resetDatabase(ctx.prisma);
    await ctx.prisma.wilaya.deleteMany({ where: { id: TEST_WILAYA_ID } });
    await ctx.app.close();
  });

  const staff = async (roleKey: 'inventory_manager' | 'order_manager' | 'marketing_manager') =>
    bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey, email: `${roleKey}@nuvora.test` })));

  const variant = async (allowBackorder = false) => {
    const product = await ctx.prisma.product.create({ data: {} });
    return ctx.prisma.productVariant.create({
      data: { productId: product.id, sku: `SKU-${product.id}`, title: 'Default', price: '1000.00', allowBackorder },
    });
  };

  const adjust = (authorization: string, body: Record<string, unknown>) =>
    http().post('/api/inventory/adjustments').set('Authorization', authorization).send(body);

  const levelOf = async (variantId: string) => (await inventory.levels([variantId])).get(variantId);

  let orderCount = 0;
  const order = async () => {
    await ctx.prisma.wilaya.upsert({ where: { id: TEST_WILAYA.id }, update: {}, create: TEST_WILAYA });
    orderCount += 1;
    const phoneE164 = `+21355000000${orderCount}`;
    const customer = await ctx.prisma.customer.create({ data: { fullName: 'Amina Benali', phoneE164 } });
    return ctx.prisma.order.create({
      data: {
        orderNumber: `NV-TEST-${customer.id}`,
        customerId: customer.id,
        shippingFullName: 'Amina Benali',
        shippingPhoneE164: phoneE164,
        wilayaId: TEST_WILAYA.id,
        wilayaName: TEST_WILAYA.nameFr,
        subtotal: '0',
        total: '0',
      },
    });
  };

  it('records a movement for each change, with the actor and reason', async () => {
    const shirt = await variant();
    const manager = await staff('inventory_manager');

    const received = await adjust(manager, { variantId: shirt.id, delta: DELIVERY, reason: 'received', note: 'Supplier delivery' }).expect(
      HttpStatus.CREATED,
    );
    expect(received.body).toMatchObject({ variantId: shirt.id, onHand: DELIVERY, reserved: 0, available: DELIVERY });
    await adjust(manager, { variantId: shirt.id, delta: -DAMAGED, reason: 'damage' }).expect(HttpStatus.CREATED);

    const movements = await http().get('/api/inventory/movements').query({ variantId: shirt.id }).set('Authorization', manager).expect(HttpStatus.OK);
    expect(movements.body.items).toMatchObject([
      { delta: -DAMAGED, reason: 'damage' },
      { delta: DELIVERY, reason: 'received', note: 'Supplier delivery', actor: { email: 'inventory_manager@nuvora.test' } },
    ]);
    expect(movements.body.total).toBe(movements.body.items.length);
  });

  it('refuses stock below zero with 409 and leaves no movement', async () => {
    const shirt = await variant();
    const manager = await staff('inventory_manager');
    await adjust(manager, { variantId: shirt.id, delta: SMALL_STOCK, reason: 'received' }).expect(HttpStatus.CREATED);

    const refused = await adjust(manager, { variantId: shirt.id, delta: -TOO_MANY, reason: 'correction' }).expect(HttpStatus.CONFLICT);
    expect(refused.body.code).toBe('insufficient_stock');
    expect(await ctx.prisma.stockMovement.count({ where: { variantId: shirt.id } })).toBe(1);
    expect(await levelOf(shirt.id)).toMatchObject({ onHand: SMALL_STOCK });
  });

  it('a new quantity records the difference as the movement', async () => {
    const shirt = await variant();
    const manager = await staff('inventory_manager');
    await adjust(manager, { variantId: shirt.id, delta: COUNTED_BEFORE, reason: 'received' }).expect(HttpStatus.CREATED);

    const counted = await adjust(manager, { variantId: shirt.id, setTo: COUNTED_AFTER, reason: 'correction' }).expect(HttpStatus.CREATED);
    expect(counted.body.onHand).toBe(COUNTED_AFTER);
    const last = await ctx.prisma.stockMovement.findFirstOrThrow({ where: { variantId: shirt.id }, orderBy: { id: 'desc' } });
    expect(last).toMatchObject({ delta: COUNTED_AFTER - COUNTED_BEFORE, reason: 'correction' });

    // Setting the quantity it already has changes nothing and records nothing.
    const before = await ctx.prisma.stockMovement.count({ where: { variantId: shirt.id } });
    await adjust(manager, { variantId: shirt.id, setTo: COUNTED_AFTER, reason: 'correction' }).expect(HttpStatus.CREATED);
    expect(await ctx.prisma.stockMovement.count({ where: { variantId: shirt.id } })).toBe(before);
  });

  it('validates the request: one of delta or setTo, a staff reason, a live variant', async () => {
    const shirt = await variant();
    const manager = await staff('inventory_manager');
    await adjust(manager, { variantId: shirt.id, reason: 'received' }).expect(HttpStatus.BAD_REQUEST);
    await adjust(manager, { variantId: shirt.id, delta: 1, setTo: 1, reason: 'received' }).expect(HttpStatus.BAD_REQUEST);
    await adjust(manager, { variantId: shirt.id, delta: 0, reason: 'received' }).expect(HttpStatus.BAD_REQUEST);
    await adjust(manager, { variantId: shirt.id, delta: 1, reason: 'sale' }).expect(HttpStatus.BAD_REQUEST);
    await adjust(manager, { variantId: shirt.id, setTo: -1, reason: 'correction' }).expect(HttpStatus.BAD_REQUEST);

    await ctx.prisma.productVariant.update({ where: { id: shirt.id }, data: { deletedAt: new Date() } });
    await adjust(manager, { variantId: shirt.id, delta: 1, reason: 'received' }).expect(HttpStatus.NOT_FOUND);
  });

  it('needs inventory.adjust to change stock and inventory.read to see history', async () => {
    const shirt = await variant();
    const reader = await staff('order_manager');
    const outsider = await staff('marketing_manager');
    await adjust(reader, { variantId: shirt.id, delta: 1, reason: 'received' }).expect(HttpStatus.FORBIDDEN);
    await http()
      .patch(`/api/inventory/items/${shirt.id}`)
      .set('Authorization', reader)
      .send({ lowStockThreshold: THRESHOLD })
      .expect(HttpStatus.FORBIDDEN);
    await http().get('/api/inventory/movements').query({ variantId: shirt.id }).set('Authorization', reader).expect(HttpStatus.OK);
    await http().get('/api/inventory/movements').query({ variantId: shirt.id }).set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
  });

  it('sets and clears the low-stock threshold without a movement', async () => {
    const shirt = await variant();
    const manager = await staff('inventory_manager');
    const set = await http()
      .patch(`/api/inventory/items/${shirt.id}`)
      .set('Authorization', manager)
      .send({ lowStockThreshold: THRESHOLD })
      .expect(HttpStatus.OK);
    expect(set.body).toMatchObject({ onHand: 0, lowStockThreshold: THRESHOLD });
    const cleared = await http()
      .patch(`/api/inventory/items/${shirt.id}`)
      .set('Authorization', manager)
      .send({ lowStockThreshold: null })
      .expect(HttpStatus.OK);
    expect(cleared.body.lowStockThreshold).toBeNull();
    expect(await ctx.prisma.stockMovement.count()).toBe(0);
  });

  it('ten concurrent +1 adjustments end at +10 with ten movements', async () => {
    const shirt = await variant();
    await Promise.all(
      Array.from({ length: CONCURRENT_ADJUSTMENTS }, () => inventory.adjust({ variantId: shirt.id, delta: 1, reason: 'received', actorId: null })),
    );
    expect(await levelOf(shirt.id)).toMatchObject({ onHand: CONCURRENT_ADJUSTMENTS });
    expect(await ctx.prisma.stockMovement.count({ where: { variantId: shirt.id } })).toBe(CONCURRENT_ADJUSTMENTS);
  });

  it('levels reports zero for a variant that never had stock', async () => {
    const shirt = await variant();
    expect(await levelOf(shirt.id)).toEqual({ variantId: shirt.id, onHand: 0, reserved: 0, available: 0, lowStockThreshold: null });
  });

  describe('reservations', () => {
    it('reserve holds stock, release gives it back, commit sells it', async () => {
      const shirt = await variant();
      const first = await order();
      const second = await order();
      await inventory.adjust({ variantId: shirt.id, delta: RECEIVED_FOR_ORDERS, reason: 'received', actorId: null });

      await ctx.prisma.$transaction((tx) => inventory.reserve(shirt.id, FIRST_ORDER_QTY, { orderId: first.id }, tx));
      await ctx.prisma.$transaction((tx) => inventory.reserve(shirt.id, SECOND_ORDER_QTY, { orderId: second.id }, tx));
      const held = FIRST_ORDER_QTY + SECOND_ORDER_QTY;
      expect(await levelOf(shirt.id)).toMatchObject({ onHand: RECEIVED_FOR_ORDERS, reserved: held, available: RECEIVED_FOR_ORDERS - held });

      await ctx.prisma.$transaction((tx) => inventory.release(shirt.id, { orderId: second.id }, tx));
      await ctx.prisma.$transaction((tx) => inventory.commit(shirt.id, { orderId: first.id }, tx));
      const left = RECEIVED_FOR_ORDERS - FIRST_ORDER_QTY;
      expect(await levelOf(shirt.id)).toMatchObject({ onHand: left, reserved: 0, available: left });

      const sale = await ctx.prisma.stockMovement.findFirstOrThrow({ where: { variantId: shirt.id, reason: 'sale' } });
      expect(sale).toMatchObject({ delta: -FIRST_ORDER_QTY, referenceType: 'order', referenceId: first.id });
      const statuses = await ctx.prisma.stockReservation.findMany({ orderBy: { createdAt: 'asc' }, select: { orderId: true, status: true } });
      expect(statuses).toEqual([
        { orderId: first.id, status: 'consumed' },
        { orderId: second.id, status: 'released' },
      ]);
    });

    it('refuses to reserve more than is available', async () => {
      const shirt = await variant();
      const placed = await order();
      await inventory.adjust({ variantId: shirt.id, delta: SMALL_STOCK, reason: 'received', actorId: null });
      await expect(ctx.prisma.$transaction((tx) => inventory.reserve(shirt.id, TOO_MANY, { orderId: placed.id }, tx))).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
      });
      expect(await ctx.prisma.stockReservation.count()).toBe(0);
    });

    it('a backorder variant reserves what is there and accepts the rest', async () => {
      const shirt = await variant(true);
      const placed = await order();
      await inventory.adjust({ variantId: shirt.id, delta: 1, reason: 'received', actorId: null });

      const reserved = await ctx.prisma.$transaction((tx) => inventory.reserve(shirt.id, BACKORDER_REQUEST, { orderId: placed.id }, tx));
      expect(reserved).toBe(1);
      expect(await levelOf(shirt.id)).toMatchObject({ onHand: 1, reserved: 1, available: 0 });
    });
  });
});
