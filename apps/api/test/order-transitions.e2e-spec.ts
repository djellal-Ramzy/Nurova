import { ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import type { PermissionKey } from '@nuvora/contracts';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderTransitionService, type OrderActor } from '../src/modules/orders/order-transition.service.js';
import { createTestApp, createUser, resetDatabase, type TestContext } from './support/harness.js';

/** Not an official code (1-58) and not used by other suites (90: inventory, 99: unknown). */
const TEST_WILAYA_ID = 91;
const TEST_WILAYA = { id: TEST_WILAYA_ID, code: String(TEST_WILAYA_ID), nameFr: 'Test transitions', nameAr: 'اختبار' };
const PHONE_SUFFIX_DIGITS = 2;
const MONEY_DECIMALS = 2;
const STOCK = 10;
const ORDER_QTY = 2;
const UNIT_PRICE = '1500.00';
const TOTAL = '3000.00';
const STALE_VERSION = 7;

const ALL_STAFF_PERMISSIONS: PermissionKey[] = ['orders.confirm', 'orders.cancel', 'orders.write', 'shipping.manage'];

/** Every status change goes through the transition table, with its stock, payment and history effects. */
describe('Order transitions (e2e)', () => {
  let ctx: TestContext;
  let transitions: OrderTransitionService;
  let inventory: InventoryService;
  let staffId: string;
  let sequence = 0;

  beforeAll(async () => {
    ctx = await createTestApp();
    transitions = ctx.app.get(OrderTransitionService);
    inventory = ctx.app.get(InventoryService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.wilaya.upsert({ where: { id: TEST_WILAYA.id }, update: {}, create: TEST_WILAYA });
    staffId = (await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' })).id;
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.deliveryProvider.deleteMany({ where: { code: 'test-manual' } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: TEST_WILAYA.id } });
    await ctx.app.close();
  });

  const staff = (permissions: PermissionKey[] = ALL_STAFF_PERMISSIONS): OrderActor => ({
    type: 'staff',
    user: { id: staffId, permissions: new Set(permissions) },
  });

  /** An order as OrderCreationService will leave it: stock reserved, COD payment pending. */
  const placeOrder = async (overrides: { confirmationStatus?: string } = {}) => {
    sequence += 1;
    const product = await ctx.prisma.product.create({ data: {} });
    const variant = await ctx.prisma.productVariant.create({ data: { productId: product.id, sku: `TR-${product.id}`, title: 'Default', price: UNIT_PRICE } });
    await inventory.adjust({ variantId: variant.id, reason: 'received', delta: STOCK, actorId: null });
    const phoneE164 = `+2135550000${String(sequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`;
    const customer = await ctx.prisma.customer.create({ data: { fullName: 'Amina Benali', phoneE164 } });
    const order = await ctx.prisma.order.create({
      data: {
        orderNumber: `NV-TEST-${customer.id}`,
        customerId: customer.id,
        shippingFullName: 'Amina Benali',
        shippingPhoneE164: phoneE164,
        wilayaId: TEST_WILAYA.id,
        wilayaName: TEST_WILAYA.nameFr,
        subtotal: TOTAL,
        total: TOTAL,
        codAmount: TOTAL,
        confirmationStatus: overrides.confirmationStatus ?? 'awaiting',
        items: { create: { productId: product.id, variantId: variant.id, productTitle: 'Shirt', sku: variant.sku, quantity: ORDER_QTY, unitPrice: UNIT_PRICE, listPrice: UNIT_PRICE, lineTotal: TOTAL } },
        payments: { create: { method: 'cod', provider: 'carrier', amount: TOTAL } },
      },
    });
    await ctx.prisma.$transaction((tx) => inventory.reserve(variant.id, ORDER_QTY, { orderId: order.id }, tx));
    return { orderId: order.id, variantId: variant.id, customerId: customer.id, phoneE164 };
  };

  const addShipment = async (orderId: string, status: string) => {
    const provider = await ctx.prisma.deliveryProvider.upsert({
      where: { code: 'test-manual' },
      update: {},
      create: { code: 'test-manual', name: 'Manual', apiFamily: 'manual' },
    });
    return ctx.prisma.shipment.create({ data: { orderId, providerId: provider.id, deliveryMode: 'home', status, idempotencyKey: `shipment:${orderId}:${status}` } });
  };

  const orderOf = (orderId: string) => ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: true, items: true } });
  const levelOf = async (variantId: string) => (await inventory.levels([variantId])).get(variantId);
  const apply = (orderId: string, action: Parameters<OrderTransitionService['apply']>[0]['action'], actor: OrderActor, extra: Record<string, unknown> = {}) =>
    transitions.apply({ orderId, action, actor, ...extra });

  /** Moves an order to ready_to_ship with a created shipment. */
  const readyToShip = async () => {
    const placed = await placeOrder();
    await apply(placed.orderId, 'confirm', staff());
    await addShipment(placed.orderId, 'created');
    await apply(placed.orderId, 'mark_ready_to_ship', { type: 'system' });
    return placed;
  };

  it('staff confirmation keeps the reservation and records history and audit', async () => {
    const { orderId, variantId } = await placeOrder();
    const result = await apply(orderId, 'confirm', staff());
    expect(result).toMatchObject({ applied: true, status: 'confirmed', version: 1, steps: ['T2'], events: ['order.confirmed'] });

    const order = await orderOf(orderId);
    expect(order).toMatchObject({ status: 'confirmed', confirmationStatus: 'confirmed', confirmationMethod: 'staff_call', version: 1 });
    expect(order.confirmedAt).not.toBeNull();
    expect(await levelOf(variantId)).toMatchObject({ onHand: STOCK, reserved: ORDER_QTY });

    const history = await ctx.prisma.orderStatusHistory.findMany({ where: { orderId }, orderBy: { id: 'asc' } });
    expect(history.map((row) => [row.field, row.fromValue, row.toValue, row.source, row.actorId])).toEqual([
      ['status', 'awaiting_confirmation', 'confirmed', 'staff', staffId],
      ['confirmation_status', 'awaiting', 'confirmed', 'staff', staffId],
    ]);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'order.status_changed', entityId: orderId } })).toBe(1);
    expect((await ctx.prisma.customerRiskProfile.findUniqueOrThrow({ where: { customerId: order.customerId } })).confirmedOrders).toBe(1);
  });

  it('cancellation before handover releases the stock and voids the payment', async () => {
    const { orderId, variantId } = await placeOrder();
    await apply(orderId, 'cancel', staff(), { reasonCode: 'customer_request', comment: 'Called back to cancel' });

    const order = await orderOf(orderId);
    expect(order).toMatchObject({ status: 'cancelled', cancelReason: 'customer_request', paymentStatus: 'voided', confirmationStatus: 'cancelled' });
    expect(order.payments[0]?.status).toBe('cancelled');
    expect(await levelOf(variantId)).toMatchObject({ onHand: STOCK, reserved: 0 });
    expect(await ctx.prisma.stockReservation.findFirstOrThrow({ where: { orderId } })).toMatchObject({ status: 'released' });
  });

  it('staff must give a valid cancellation reason', async () => {
    const { orderId } = await placeOrder();
    await expect(apply(orderId, 'cancel', staff())).rejects.toThrow(BadRequestException);
    await expect(apply(orderId, 'cancel', staff(), { reasonCode: 'bored' })).rejects.toThrow(BadRequestException);
  });

  it('handover commits the stock once and records the sale', async () => {
    const { orderId, variantId } = await readyToShip();
    await apply(orderId, 'mark_shipped', staff());
    const order = await orderOf(orderId);
    expect(order).toMatchObject({ status: 'shipped', fulfillmentStatus: 'fulfilled' });
    expect(order.items[0]?.fulfilledQty).toBe(ORDER_QTY);
    expect(await levelOf(variantId)).toMatchObject({ onHand: STOCK - ORDER_QTY, reserved: 0 });
    expect(await ctx.prisma.stockMovement.count({ where: { referenceId: orderId, reason: 'sale' } })).toBe(1);
  });

  it('a carrier "delivered" that skips states replays them: stock committed once, payment collected', async () => {
    const { orderId, variantId } = await readyToShip();
    const result = await apply(orderId, 'mark_delivered', { type: 'carrier' });
    expect(result).toMatchObject({ applied: true, status: 'delivered', steps: ['T8', 'T10'], events: ['shipment.shipped', 'order.delivered'] });

    const order = await orderOf(orderId);
    expect(order).toMatchObject({ status: 'delivered', paymentStatus: 'collected' });
    expect(order.payments[0]).toMatchObject({ status: 'collected' });
    expect(order.payments[0]?.collectedAmount?.toFixed(MONEY_DECIMALS)).toBe(TOTAL);
    expect(await levelOf(variantId)).toMatchObject({ onHand: STOCK - ORDER_QTY, reserved: 0 });

    // The same event again, and a late "shipped": ignored, nothing changes.
    expect(await apply(orderId, 'mark_delivered', { type: 'carrier' })).toEqual({ applied: false, reason: 'not_allowed', status: 'delivered' });
    expect(await apply(orderId, 'mark_shipped', { type: 'carrier' })).toEqual({ applied: false, reason: 'not_allowed', status: 'delivered' });
    expect(await ctx.prisma.stockMovement.count({ where: { referenceId: orderId, reason: 'sale' } })).toBe(1);
  });

  it('a refused parcel fails the payment and counts as a refusal', async () => {
    const { orderId, customerId } = await readyToShip();
    await apply(orderId, 'mark_shipped', { type: 'carrier' });
    await apply(orderId, 'start_return', { type: 'carrier' }, { reasonCode: 'refused' });
    expect(await orderOf(orderId)).toMatchObject({ status: 'returning', paymentStatus: 'failed' });
    expect((await ctx.prisma.customerRiskProfile.findUniqueOrThrow({ where: { customerId } })).refusedOrders).toBe(1);
  });

  it('two staff members confirming at once: one succeeds, the other gets a conflict', async () => {
    const { orderId } = await placeOrder();
    const results = await Promise.allSettled([apply(orderId, 'confirm', staff()), apply(orderId, 'confirm', staff())]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toBeInstanceOf(ConflictException);
    expect((await orderOf(orderId)).version).toBe(1);
  });

  it('a stale expected version is refused and nothing changes', async () => {
    const { orderId } = await placeOrder();
    await expect(apply(orderId, 'confirm', staff(), { expectedVersion: STALE_VERSION })).rejects.toThrow(ConflictException);
    expect((await orderOf(orderId)).status).toBe('awaiting_confirmation');
  });

  it('staff without the permission are refused', async () => {
    const { orderId } = await placeOrder();
    await expect(apply(orderId, 'confirm', staff(['orders.read' as PermissionKey]))).rejects.toThrow(ForbiddenException);
  });

  it('a customer cannot cancel once the order is being prepared', async () => {
    const { orderId } = await placeOrder();
    await apply(orderId, 'confirm', staff());
    await apply(orderId, 'start_preparing', staff());
    await expect(apply(orderId, 'cancel', { type: 'customer', customerAccountId: null })).rejects.toThrow(ConflictException);
  });

  it('an order held for review is confirmed only by staff, with a comment', async () => {
    const { orderId } = await placeOrder({ confirmationStatus: 'manual_review' });
    await expect(apply(orderId, 'confirm', { type: 'system' })).rejects.toThrow(ConflictException);
    await expect(apply(orderId, 'confirm', staff())).rejects.toThrow(BadRequestException);
    await apply(orderId, 'confirm', staff(), { comment: 'Called: genuine customer' });
    expect((await orderOf(orderId)).status).toBe('confirmed');
  });

  it('ready to ship needs a live shipment; cancelling it then needs the shipment cancelled', async () => {
    const { orderId } = await placeOrder();
    await apply(orderId, 'confirm', staff());
    await expect(apply(orderId, 'mark_ready_to_ship', { type: 'system' })).rejects.toThrow(ConflictException);
    const shipment = await addShipment(orderId, 'created');
    await apply(orderId, 'mark_ready_to_ship', { type: 'system' });
    await expect(apply(orderId, 'cancel', staff(), { reasonCode: 'customer_request' })).rejects.toThrow(ConflictException);
    await ctx.prisma.shipment.update({ where: { id: shipment.id }, data: { status: 'cancelled' } });
    await apply(orderId, 'cancel', staff(), { reasonCode: 'customer_request' });
    expect((await orderOf(orderId)).status).toBe('cancelled');
  });

  it('the status history cannot be edited', async () => {
    const { orderId } = await placeOrder();
    await apply(orderId, 'confirm', staff());
    const row = await ctx.prisma.orderStatusHistory.findFirstOrThrow({ where: { orderId } });
    await expect(ctx.prisma.orderStatusHistory.update({ where: { id: row.id }, data: { comment: 'rewritten' } })).rejects.toThrow();
  });
});
