import { ConflictException } from '@nestjs/common';
import type { PermissionKey } from '@nuvora/contracts';
import { DiscountLookupService } from '../src/modules/discounts/discount-lookup.service.js';
import { releaseUses } from '../src/modules/discounts/discount-usage.js';
import { OrderCreationService } from '../src/modules/orders/order-creation.service.js';
import { OrderEditService } from '../src/modules/orders/order-edit.service.js';
import { OrderTransitionService, type OrderActor } from '../src/modules/orders/order-transition.service.js';
import { createTestApp, createUser, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 94;
const COMMUNE_ID = 9401;
const DESTINATION = { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 200 logements' };
const ONE_SECOND_MS = 1000;
const DAY_MS = 86_400_000;
const WEIGHT_GRAMS = 300;
const PHONE_SUFFIX_DIGITS = 4;
const CENTS = 2;
const DUO = 2;
const TRIO = 3;
const NONE = 0;
const ONE_USE = 1;
const TWO_USES = 2;
const STAFF_PERMISSIONS: PermissionKey[] = ['orders.confirm', 'orders.cancel', 'orders.write', 'shipping.manage'];

/** A discount's use is given back on cancel and follows staff edits through its snapshot (spec §6.6–6.7). */
describe('Discount uses on cancel and edit (e2e)', () => {
  let ctx: TestContext;
  let creation: OrderCreationService;
  let edits: OrderEditService;
  let transitions: OrderTransitionService;
  let lookup: DiscountLookupService;
  let staffId: string;
  let providerId: string;
  let sequence = 0;

  beforeAll(async () => {
    ctx = await createTestApp();
    creation = ctx.app.get(OrderCreationService);
    edits = ctx.app.get(OrderEditService);
    transitions = ctx.app.get(OrderTransitionService);
    lookup = ctx.app.get(DiscountLookupService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    lookup.forget();
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test usages', nameAr: 'استعمال' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Usage', nameAr: 'استعمال' } });
    providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true } })).id;
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, communeId: null, externalCode: String(WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00', source: 'manual' } });
    staffId = (await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' })).id;
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    lookup.forget();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  const staffActor = (): OrderActor => ({ type: 'staff', user: { id: staffId, permissions: new Set(STAFF_PERMISSIONS) } });
  const staff = () => ({ id: staffId, permissions: new Set(STAFF_PERMISSIONS) });

  const product = async (slug: string) => {
    const created = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: `منتج ${slug}`, slug } },
        variants: { create: { sku: `SKU-${slug}`, title: 'Default', price: '2500.00', weightGrams: WEIGHT_GRAMS, trackInventory: false } },
      },
      include: { variants: true },
    });
    return { productId: created.id, variantId: created.variants[0].id };
  };

  type Seed = Partial<{ value: string; minSubtotal: string; usageLimit: number }>;
  const codeDiscount = (code: string, seed: Seed = {}) =>
    ctx.prisma.discount.create({
      data: { name: code, titleAr: code, method: 'code', valueType: 'percentage', value: seed.value ?? '10.00', minSubtotal: seed.minSubtotal, usageLimit: seed.usageLimit, coupons: { create: { code } } },
      include: { coupons: true },
    });

  const order = async (variantId: string, quantity: number, expectedTotal: string, couponCode?: string) => {
    sequence += 1;
    const placed = await creation.create(
      {
        source: { type: 'items', items: [{ variantId, quantity }] },
        locale: 'ar',
        customer: { fullName: 'Amina Benali', phone: `0663 44 ${String(sequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: DESTINATION,
        shipping: { deliveryMode: 'home' },
        couponCode,
        expectedTotal,
      },
      { actor: { type: 'customer', customerAccountId: null } },
    );
    return placed.orderId;
  };

  const counters = async (discountId: string) => {
    const row = await ctx.prisma.discount.findUniqueOrThrow({ where: { id: discountId }, include: { coupons: true } });
    return { discount: row.usageCount, coupon: row.coupons[0]?.usageCount ?? NONE };
  };

  const orderRow = (orderId: string) => ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { discounts: true, couponRedemptions: true, items: true } });
  const versionOf = async (orderId: string) => (await orderRow(orderId)).version;
  const edit = async (orderId: string, items: { variantId: string; quantity: number }[], extra: Record<string, unknown> = {}) =>
    edits.edit(orderId, { expectedVersion: await versionOf(orderId), items, ...extra }, staff());

  it('cancel reverses redemption and counters', async () => {
    const shirt = await product('use-cancel');
    const created = await codeDiscount('CANCEL10');
    const orderId = await order(shirt.variantId, 1, '2850.00', 'CANCEL10');
    expect(await counters(created.id)).toEqual({ discount: ONE_USE, coupon: ONE_USE });
    await transitions.apply({ orderId, action: 'cancel', actor: staffActor(), reasonCode: 'customer_request' });
    expect((await orderRow(orderId)).couponRedemptions[0].status).toBe('reversed');
    expect(await counters(created.id)).toEqual({ discount: NONE, coupon: NONE });
  });

  it('cancel twice does not decrement twice', async () => {
    const shirt = await product('use-twice');
    const created = await codeDiscount('TWICE10');
    const first = await order(shirt.variantId, 1, '2850.00', 'TWICE10');
    await order(shirt.variantId, DUO, '5100.00', 'TWICE10');
    expect(await counters(created.id)).toEqual({ discount: TWO_USES, coupon: TWO_USES });
    await transitions.apply({ orderId: first, action: 'cancel', actor: staffActor(), reasonCode: 'customer_request' });
    await ctx.prisma.$transaction((tx) => releaseUses(tx, first));
    expect(await counters(created.id)).toEqual({ discount: ONE_USE, coupon: ONE_USE });
  });

  it('delivered order keeps its use', async () => {
    const shirt = await product('use-delivered');
    const created = await codeDiscount('KEEP10');
    const orderId = await order(shirt.variantId, 1, '2850.00', 'KEEP10');
    await transitions.apply({ orderId, action: 'confirm', actor: staffActor() });
    await ctx.prisma.shipment.create({ data: { orderId, providerId, deliveryMode: 'home', status: 'created', idempotencyKey: `shipment:${orderId}` } });
    await transitions.apply({ orderId, action: 'mark_ready_to_ship', actor: { type: 'system' } });
    await transitions.apply({ orderId, action: 'mark_delivered', actor: { type: 'carrier' } });
    const row = await orderRow(orderId);
    expect(row.status).toBe('delivered');
    expect(row.couponRedemptions[0].status).toBe('applied');
    expect(await counters(created.id)).toEqual({ discount: ONE_USE, coupon: ONE_USE });
  });

  it('edit recomputes percentage on new subtotal', async () => {
    const shirt = await product('use-edit');
    await codeDiscount('EDIT10');
    const orderId = await order(shirt.variantId, 1, '2850.00', 'EDIT10');
    await edit(orderId, [{ variantId: shirt.variantId, quantity: DUO }]);
    const row = await orderRow(orderId);
    expect(row.discountTotal.toFixed(CENTS)).toBe('500.00');
    expect(row.total.toFixed(CENTS)).toBe('5100.00');
    expect(row.codAmount.toFixed(CENTS)).toBe('5100.00');
    expect(row.discounts[0].amount.toFixed(CENTS)).toBe('500.00');
  });

  it('edit uses snapshot', async () => {
    const shirt = await product('use-snapshot');
    const created = await codeDiscount('SNAP10');
    const orderId = await order(shirt.variantId, 1, '2850.00', 'SNAP10');
    await ctx.prisma.discount.update({ where: { id: created.id }, data: { value: '50.00', isActive: false } });
    await edit(orderId, [{ variantId: shirt.variantId, quantity: DUO }]);
    expect((await orderRow(orderId)).discountTotal.toFixed(CENTS)).toBe('500.00');
  });

  it('edit below minSubtotal: refused until confirmed, then the row goes and the use is given back; raising the subtotal later does not bring it back', async () => {
    const shirt = await product('use-minimum');
    const created = await codeDiscount('MIN10', { minSubtotal: '4000.00' });
    const orderId = await order(shirt.variantId, DUO, '5100.00', 'MIN10');

    const refused = await edit(orderId, [{ variantId: shirt.variantId, quantity: 1 }]).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ConflictException);
    expect((refused as ConflictException).getResponse()).toMatchObject({ code: 'discount_removal', discountRemoved: true, totals: { discountTotal: '0.00', total: '3100.00' } });
    expect((await orderRow(orderId)).discounts).toHaveLength(ONE_USE);

    await edit(orderId, [{ variantId: shirt.variantId, quantity: 1 }], { confirmDiscountRemoval: true });
    const removed = await orderRow(orderId);
    expect(removed.discounts).toHaveLength(NONE);
    expect(removed.couponRedemptions[0].status).toBe('reversed');
    expect(removed.total.toFixed(CENTS)).toBe('3100.00');
    expect(await counters(created.id)).toEqual({ discount: NONE, coupon: NONE });

    await edit(orderId, [{ variantId: shirt.variantId, quantity: TRIO }]);
    expect((await orderRow(orderId)).discountTotal.toFixed(CENTS)).toBe('0.00');
  });

  it('added line during edit gets live campaign price', async () => {
    const shirt = await product('use-kept');
    const cap = await product('use-added');
    const orderId = await order(shirt.variantId, 1, '3100.00');
    await ctx.prisma.discount.create({
      data: {
        name: 'Soldes',
        titleAr: 'تخفيضات',
        method: 'automatic',
        valueType: 'percentage',
        value: '20.00',
        appliesTo: 'products',
        startsAt: new Date(Date.now() - DAY_MS),
        endsAt: new Date(Date.now() + DAY_MS),
        products: { create: { productId: cap.productId } },
      },
    });
    lookup.forget();
    await edit(orderId, [
      { variantId: shirt.variantId, quantity: 1 },
      { variantId: cap.variantId, quantity: 1 },
    ]);
    const row = await orderRow(orderId);
    const added = row.items.find((item) => item.variantId === cap.variantId);
    expect(added?.unitPrice.toFixed(CENTS)).toBe('2000.00');
    expect(added?.listPrice.toFixed(CENTS)).toBe('2500.00');
    expect(added?.discountAmount.toFixed(CENTS)).toBe('500.00');
    expect(row.subtotal.toFixed(CENTS)).toBe('4500.00');
  });
});
