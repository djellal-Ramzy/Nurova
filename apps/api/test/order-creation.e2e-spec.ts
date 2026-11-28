import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException } from '@nestjs/common';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext, type OrderDraft } from '../src/modules/orders/order-creation.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 94;
const OTHER_WILAYA_ID = 93;
const COMMUNE_ID = 9401;
const OTHER_COMMUNE_ID = 9301;
const STOCK = 10;
const TWO = 2;
const ONE_SECOND_MS = 1000;
const ONE_DAY_MS = 86_400_000;
const WEIGHT_GRAMS = 300;
const PHONE_SUFFIX_DIGITS = 4;
/** Stock figures must never reach the buyer. */
const STOCK_WORDS = ['available', 'onHand', 'reserved'];
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.7', userAgent: 'test-agent' };

type Product = { productId: string; variantId: string };

/** OrderCreationService: the one way an order comes to exist. */
describe('Order creation (e2e)', () => {
  let ctx: TestContext;
  let orders: OrderCreationService;
  let inventory: InventoryService;
  let phoneSequence = 0;
  let lastPhone = '';

  beforeAll(async () => {
    ctx = await createTestApp();
    orders = ctx.app.get(OrderCreationService);
    inventory = ctx.app.get(InventoryService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.watchlistEntry.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test commandes', nameAr: 'طلبات' } });
    await ctx.prisma.wilaya.upsert({ where: { id: OTHER_WILAYA_ID }, update: {}, create: { id: OTHER_WILAYA_ID, code: String(OTHER_WILAYA_ID), nameFr: 'Ailleurs', nameAr: 'مكان آخر' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Centre', nameAr: 'المركز' } });
    await ctx.prisma.commune.upsert({ where: { id: OTHER_COMMUNE_ID }, update: {}, create: { id: OTHER_COMMUNE_ID, wilayaId: OTHER_WILAYA_ID, nameFr: 'Loin', nameAr: 'بعيد' } });
    const providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true, enabledModes: ['home', 'stop_desk'] } })).id;
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, communeId: null, externalCode: String(WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00', source: 'manual' } });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.watchlistEntry.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: { in: [COMMUNE_ID, OTHER_COMMUNE_ID] } } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: { in: [WILAYA_ID, OTHER_WILAYA_ID] } } });
    await ctx.app.close();
  });

  const product = async (slug: string, options: { price?: string; stock?: number } = {}): Promise<Product> => {
    const created = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: [{ locale: 'ar', title: `منتج ${slug}`, slug }, { locale: 'fr', title: `Produit ${slug}`, slug: `fr-${slug}` }] },
        variants: { create: { sku: `SKU-${slug}`, title: 'Default', price: options.price ?? '2500.00', weightGrams: WEIGHT_GRAMS } },
      },
      include: { variants: true },
    });
    const variantId = created.variants[0].id;
    await inventory.adjust({ variantId, reason: 'received', delta: options.stock ?? STOCK, actorId: null });
    return { productId: created.id, variantId };
  };

  const nextPhone = (): string => {
    phoneSequence += 1;
    lastPhone = `0555 66 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`;
    return lastPhone;
  };

  const draft = (source: OrderDraft['source'], overrides: Partial<OrderDraft> = {}): OrderDraft => ({
    source,
    locale: 'fr',
    customer: { fullName: 'Amina Benali', phone: nextPhone() },
    destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 200 logements, bloc B' },
    shipping: { deliveryMode: 'home' },
    ...overrides,
  });

  const buyNow = (item: Product, quantity = 1): OrderDraft['source'] => ({ type: 'items', items: [{ variantId: item.variantId, quantity }] });
  const reservedOf = async (variantId: string) => (await inventory.levels([variantId])).get(variantId)?.reserved;
  const codeOf = (error: unknown) => (error instanceof HttpException ? (error.getResponse() as { code?: string }).code : String(error));

  it('Buy Now creates a complete order and leaves the cart untouched', async () => {
    const shirt = await product('creation-shirt');
    const cart = await ctx.prisma.cart.create({ data: { token: 'buy-now-cart', items: { create: { productId: shirt.productId, variantId: shirt.variantId, quantity: 1 } } } });

    const placed = await orders.create(draft(buyNow(shirt, TWO)), GUEST);
    expect(placed).toMatchObject({ duplicate: false, status: 'awaiting_confirmation', total: '5600.00', codAmount: '5600.00', nextStep: 'await_call', shipping: { fee: '600.00', deliveryMode: 'home' } });
    expect(placed.accessToken).toEqual(expect.any(String));

    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId }, include: { items: true, payments: true, statusHistory: true, riskAssessments: true, customer: true } });
    expect(order).toMatchObject({
      orderNumber: placed.orderNumber,
      source: 'buy_now',
      cartId: null,
      confirmationStatus: 'awaiting',
      holdReason: null,
      shippingPhoneE164: normalizeAlgerianPhone(lastPhone),
      wilayaName: 'Test commandes',
      communeName: 'Centre',
      locale: 'fr',
      userAgent: 'test-agent',
      ipAddress: null,
      riskLevel: 'low',
      accessTokenHash: createHash('sha256').update(placed.accessToken ?? '').digest('hex'),
    });
    expect(order.ipHash).not.toContain('41.200');
    expect(order.items).toMatchObject([{ productTitle: 'Produit creation-shirt', sku: 'SKU-creation-shirt', quantity: TWO, weightGrams: WEIGHT_GRAMS, weightIsDefault: false }]);
    expect(order.items[0].unitPrice.toFixed(TWO)).toBe('2500.00');
    expect(order.payments).toMatchObject([{ method: 'cod', status: 'pending' }]);
    expect(order.statusHistory.map((row) => `${row.field}:${row.toValue}:${row.source}`).toSorted()).toEqual(['payment_status:unpaid:customer', 'status:awaiting_confirmation:customer']);
    expect(order.riskAssessments).toHaveLength(1);
    expect(order.customer).toMatchObject({ fullName: 'Amina Benali', locale: 'fr' });
    expect(await reservedOf(shirt.variantId)).toBe(TWO);
    expect(await ctx.prisma.outboxMessage.findMany({ where: { aggregateId: placed.orderId }, select: { topic: true } })).toEqual([{ topic: 'notification.send' }]);

    const untouched = await ctx.prisma.cart.findUniqueOrThrow({ where: { id: cart.id }, include: { items: true } });
    expect(untouched).toMatchObject({ status: 'active', convertedOrderId: null, items: [{ quantity: 1 }] });
  });

  it('cart source converts the cart; a cart with changed lines is refused', async () => {
    const shirt = await product('creation-cart');
    const cart = await ctx.prisma.cart.create({ data: { token: 'cart-source', items: { create: { productId: shirt.productId, variantId: shirt.variantId, quantity: TWO } } } });
    const placed = await orders.create(draft({ type: 'cart', cartId: cart.id }), { actor: { type: 'customer', customerAccountId: null } });
    expect(await ctx.prisma.cart.findUniqueOrThrow({ where: { id: cart.id } })).toMatchObject({ status: 'converted', convertedOrderId: placed.orderId });
    expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ source: 'cart', cartId: cart.id });
    await expect(orders.create(draft({ type: 'cart', cartId: cart.id }), GUEST)).rejects.toThrow(ConflictException);

    const scarce = await product('creation-scarce', { stock: 1 });
    const changed = await ctx.prisma.cart.create({ data: { token: 'cart-changed', items: { create: { productId: scarce.productId, variantId: scarce.variantId, quantity: TWO } } } });
    const refused = await orders.create(draft({ type: 'cart', cartId: changed.id }), GUEST).catch((error: unknown) => error);
    expect(codeOf(refused)).toBe('cart_changed');
  });

  it('last unit race: one order, the other out_of_stock, reserved == 1', async () => {
    const last = await product('creation-last', { stock: 1 });
    const results = await Promise.allSettled([orders.create(draft(buyNow(last)), GUEST), orders.create(draft(buyNow(last)), GUEST)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(codeOf(rejected?.reason)).toBe('out_of_stock');
    const body = rejected?.reason instanceof HttpException ? JSON.stringify(rejected.reason.getResponse()) : '';
    expect(STOCK_WORDS.filter((word) => body.includes(word))).toEqual([]);
    expect(await reservedOf(last.variantId)).toBe(1);
    expect(await ctx.prisma.order.count()).toBe(1);
  });

  it('invalid destination rejected', async () => {
    const shirt = await product('creation-destination');
    await expect(orders.create(draft(buyNow(shirt), { destination: { wilayaId: WILAYA_ID, communeId: OTHER_COMMUNE_ID, addressLine: 'Rue des oliviers 12' } }), GUEST)).rejects.toThrow(BadRequestException);
    await expect(orders.create(draft(buyNow(shirt), { customer: { fullName: 'Amina Benali', phone: '12345' } }), GUEST)).rejects.toThrow(BadRequestException);
    expect(await ctx.prisma.order.count()).toBe(0);
    expect(await reservedOf(shirt.variantId)).toBe(0);
  });

  it('connection or method not available rejected', async () => {
    const shirt = await product('creation-method');
    const noDesk = await orders.create(draft(buyNow(shirt), { shipping: { deliveryMode: 'stop_desk' } }), GUEST).catch((error: unknown) => error);
    expect(codeOf(noDesk)).toBe('delivery_unavailable');
    await ctx.prisma.deliveryProviderAccount.updateMany({ data: { status: 'disconnected' } });
    const disconnected = await orders.create(draft(buyNow(shirt)), GUEST).catch((error: unknown) => error);
    expect(codeOf(disconnected)).toBe('delivery_unavailable');
    expect(await ctx.prisma.order.count()).toBe(0);
  });

  it('refuses what is not for sale and a stale expected total', async () => {
    const hidden = await product('creation-hidden');
    await ctx.prisma.product.update({ where: { id: hidden.productId }, data: { status: 'draft' } });
    expect(codeOf(await orders.create(draft(buyNow(hidden)), GUEST).catch((error: unknown) => error))).toBe('not_for_sale');

    const shirt = await product('creation-price');
    const stale = (await orders.create(draft(buyNow(shirt), { expectedTotal: '3000.00' }), GUEST).catch((error: unknown) => error)) as HttpException;
    expect(stale.getResponse()).toMatchObject({ code: 'price_changed', quote: { subtotal: '2500.00', shippingFee: '600.00', total: '3100.00' } });
    expect(JSON.stringify(stale.getResponse())).not.toContain('carrierCost');
    await expect(orders.create(draft(buyNow(shirt), { expectedTotal: '3100.00' }), GUEST)).resolves.toMatchObject({ total: '3100.00' });
  });

  it('snapshot survives rate and product changes', async () => {
    const shirt = await product('creation-snapshot');
    const placed = await orders.create(draft(buyNow(shirt)), GUEST);
    await ctx.prisma.productVariant.update({ where: { id: shirt.variantId }, data: { price: '9999.00', title: 'Renamed' } });
    await ctx.prisma.shippingRate.updateMany({ data: { customerFee: '900.00' } });
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId }, include: { items: true } });
    expect(order.total.toFixed(TWO)).toBe('3100.00');
    expect(order.shippingFee.toFixed(TWO)).toBe('600.00');
    expect(order.shippingQuote).toMatchObject({ fee: '600.00', carrierCost: '450.00', weightGrams: WEIGHT_GRAMS });
    expect(order.items[0]).toMatchObject({ variantTitle: 'Default' });
    expect(order.items[0].unitPrice.toFixed(TWO)).toBe('2500.00');
  });

  it('duplicate within 10 min returns the first order', async () => {
    const shirt = await product('creation-duplicate');
    const phone = nextPhone();
    const order = draft(buyNow(shirt), { customer: { fullName: 'Amina Benali', phone } });
    const first = await orders.create(order, GUEST);
    const again = await orders.create(order, GUEST);
    expect(again).toMatchObject({ orderId: first.orderId, orderNumber: first.orderNumber, duplicate: true, accessToken: null, total: first.total });
    expect(await ctx.prisma.order.count()).toBe(1);
    expect(await reservedOf(shirt.variantId)).toBe(1);

    const different = await orders.create(draft(buyNow(shirt, TWO), { customer: { fullName: 'Amina Benali', phone } }), GUEST);
    expect(different.duplicate).toBe(false);
  });

  it('high risk → manual_review, still created', async () => {
    const shirt = await product('creation-risky');
    const phone = nextPhone();
    await ctx.prisma.watchlistEntry.create({ data: { phoneE164: normalizeAlgerianPhone(phone) ?? '', reason: 'fake orders', expiresAt: new Date(Date.now() + ONE_DAY_MS) } });
    const placed = await orders.create(draft(buyNow(shirt), { customer: { fullName: 'Amina Benali', phone } }), GUEST);
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId }, include: { statusHistory: true } });
    expect(order).toMatchObject({ status: 'awaiting_confirmation', confirmationStatus: 'manual_review', holdReason: 'high_risk', riskLevel: 'high' });
    expect(order.statusHistory.find((row) => row.field === 'confirmation_status')).toMatchObject({ toValue: 'manual_review', reasonCode: 'high_risk' });
  });
});
