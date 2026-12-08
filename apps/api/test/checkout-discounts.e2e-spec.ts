import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { AUTH_CSRF_HEADER, ORDER_TOKEN_HEADER, type CheckoutQuote, type OrderPublicView, type PlacedOrderResponse } from '@nuvora/contracts';
import request from 'supertest';
import { QuoteTokens } from '../src/modules/checkout/quote-tokens.js';
import { CouponGuessLimiter } from '../src/modules/discounts/coupon-guess-limiter.js';
import { DiscountLookupService } from '../src/modules/discounts/discount-lookup.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { createTestApp, parseSetCookies, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 93;
const COMMUNE_ID = 9301;
const STOCK = 50;
const READ_TIME_MS = 5_000;
const DAY_MS = 86_400_000;
const WEIGHT_GRAMS = 300;
const PHONE_SUFFIX_DIGITS = 4;
const DUO = 2;
const ONE_USE = 1;
const CSRF_COOKIE = 'nv_cart_csrf';
const CENTS = 2;

type Shopper = { cookies: Map<string, string> };

/** Discount codes, automatic discounts and campaigns from quote to order (spec §6.4–6.5, §6.8). */
describe('Checkout discounts (e2e)', () => {
  let ctx: TestContext;
  let tokens: QuoteTokens;
  let lookup: DiscountLookupService;
  let variantId: string;
  let phoneSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    tokens = ctx.app.get(QuoteTokens);
    lookup = ctx.app.get(DiscountLookupService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    lookup.forget();
    await ctx.prisma.idempotencyKey.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test remises', nameAr: 'تخفيضات' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Remise', nameAr: 'تخفيض' } });
    const providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true } })).id;
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, communeId: null, externalCode: String(WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00', source: 'manual' } });
    const product = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - READ_TIME_MS),
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'discount-shirt' } },
        variants: { create: { sku: 'SKU-discount', title: 'Default', price: '2500.00', weightGrams: WEIGHT_GRAMS } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    lookup.forget();
    await ctx.prisma.idempotencyKey.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  const shopper = async (): Promise<Shopper> => ({ cookies: parseSetCookies(await http().get('/api/cart')) });

  const send = (who: Shopper, test: request.Test): request.Test =>
    test.set('Cookie', [...who.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ')).set(AUTH_CSRF_HEADER, who.cookies.get(CSRF_COOKIE) ?? '');

  const nextPhone = (): string => {
    phoneSequence += 1;
    return `0662 33 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`;
  };

  const items = (quantity = 1) => ({ type: 'items', items: [{ variantId, quantity }] });

  const quote = async (who: Shopper, extra: Record<string, unknown> = {}, quantity = 1): Promise<CheckoutQuote> =>
    (
      await send(who, http().post('/api/checkout/quote'))
        .send({ source: items(quantity), locale: 'ar', destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID }, shipping: { deliveryMode: 'home' }, ...extra })
        .expect(HttpStatus.OK)
    ).body as CheckoutQuote;

  const orderBody = (overrides: Record<string, unknown> = {}, quantity = 1) => ({
    source: items(quantity),
    locale: 'ar',
    customer: { fullName: 'Amina Benali', phone: nextPhone() },
    destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 200 logements, bloc B' },
    shipping: { deliveryMode: 'home' },
    quoteToken: tokens.issue(Date.now() - READ_TIME_MS),
    ...overrides,
  });

  const place = (who: Shopper, body: object) => send(who, http().post('/api/checkout/orders').set('Idempotency-Key', randomUUID())).send(body);

  type Seed = Partial<{ code: string; value: string; customerScope: string; usageLimit: number; usageLimitPerCustomer: number; appliesTo: string; endsAt: Date; slug: string }>;

  const discount = async (name: string, seed: Seed = {}) =>
    ctx.prisma.discount.create({
      data: {
        name,
        titleAr: name,
        method: seed.code ? 'code' : 'automatic',
        valueType: 'percentage',
        value: seed.value ?? '10.00',
        customerScope: seed.customerScope,
        usageLimit: seed.usageLimit,
        usageLimitPerCustomer: seed.usageLimitPerCustomer,
        appliesTo: seed.appliesTo ?? 'order',
        startsAt: seed.appliesTo ? new Date(Date.now() - DAY_MS) : undefined,
        endsAt: seed.endsAt,
        slug: seed.slug,
        coupons: seed.code ? { create: { code: seed.code } } : undefined,
      },
      include: { coupons: true },
    });

  const campaign = async () => {
    const created = await discount('Soldes', { appliesTo: 'store', value: '20.00', endsAt: new Date(Date.now() + DAY_MS), slug: 'soldes' });
    lookup.forget();
    return created;
  };

  it('quote shows the code discount and token', async () => {
    await discount('Bienvenue', { code: 'WELCOME10' });
    const shown = await quote(await shopper(), { couponCode: 'welcome10' });
    expect(shown).toMatchObject({ subtotal: '2500.00', discountTotal: '250.00', shippingFee: '600.00', total: '2850.00' });
    expect(shown.discount).toEqual({ label: 'Bienvenue', amount: '250.00', code: 'WELCOME10', source: 'code', conditional: false });
    expect(shown.coupon).toEqual({ code: 'WELCOME10', status: 'applied', missingAmount: null });
    expect(shown.quoteToken).toEqual(expect.any(String));
  });

  it('order records OrderDiscount with snapshot, redemption and counters; codAmount equals total after discount', async () => {
    const created = await discount('Bienvenue', { code: 'WELCOME10' });
    const response = await place(await shopper(), orderBody({ couponCode: 'WELCOME10', expectedTotal: '2850.00' })).expect(HttpStatus.CREATED);
    expect(response.body as PlacedOrderResponse).toMatchObject({ total: '2850.00', codAmount: '2850.00' });
    const order = await ctx.prisma.order.findFirstOrThrow({ include: { discounts: true, couponRedemptions: true, payments: true } });
    expect(order.discountTotal.toFixed(CENTS)).toBe('250.00');
    expect(order.codAmount.toFixed(CENTS)).toBe('2850.00');
    expect(order.payments[0].amount.toFixed(CENTS)).toBe('2850.00');
    expect(order.discounts).toHaveLength(1);
    expect(order.discounts[0]).toMatchObject({ discountId: created.id, couponCode: 'WELCOME10', label: 'Bienvenue', valueType: 'percentage', target: 'order', orderItemId: null });
    expect(order.discounts[0].amount.toFixed(CENTS)).toBe('250.00');
    expect(order.discounts[0].value?.toFixed(CENTS)).toBe('10.00');
    expect(order.couponRedemptions).toEqual([expect.objectContaining({ discountId: created.id, couponId: created.coupons[0].id, status: 'applied' })]);
    const after = await ctx.prisma.discount.findUniqueOrThrow({ where: { id: created.id }, include: { coupons: true } });
    expect(after.usageCount).toBe(ONE_USE);
    expect(after.coupons[0].usageCount).toBe(ONE_USE);
  });

  it('campaign line: unitPrice, listPrice, discountAmount and a line OrderDiscount; discountTotal excludes it', async () => {
    const sale = await campaign();
    const shown = await quote(await shopper());
    expect(shown.lines[0]).toMatchObject({ basePrice: '2500.00', unitPrice: '2000.00', campaign: { label: 'Soldes', slug: 'soldes', showCountdown: false } });
    await place(await shopper(), orderBody({ expectedTotal: '2600.00' })).expect(HttpStatus.CREATED);
    const order = await ctx.prisma.order.findFirstOrThrow({ include: { items: true, discounts: true, couponRedemptions: true } });
    expect(order.subtotal.toFixed(CENTS)).toBe('2000.00');
    expect(order.discountTotal.toFixed(CENTS)).toBe('0.00');
    expect(order.items[0].unitPrice.toFixed(CENTS)).toBe('2000.00');
    expect(order.items[0].listPrice.toFixed(CENTS)).toBe('2500.00');
    expect(order.items[0].discountAmount.toFixed(CENTS)).toBe('500.00');
    expect(order.discounts).toEqual([expect.objectContaining({ discountId: sale.id, target: 'line', orderItemId: order.items[0].id, label: 'Soldes' })]);
    expect(order.couponRedemptions).toHaveLength(0);
  });

  it('first order only: second order from the same phone → 409 reason first_order_only', async () => {
    await discount('Premier achat', { customerScope: 'first_order' });
    const conditional = await quote(await shopper());
    expect(conditional.discount).toMatchObject({ amount: '250.00', conditional: true });
    const phone = nextPhone();
    const customer = { fullName: 'Amina Benali', phone };
    await place(await shopper(), orderBody({ customer, expectedTotal: '2850.00' })).expect(HttpStatus.CREATED);
    const second = await place(await shopper(), orderBody({ customer, expectedTotal: '5100.00' }, DUO)).expect(HttpStatus.CONFLICT);
    expect(second.body).toMatchObject({ code: 'price_changed', reason: 'first_order_only', quote: { discountTotal: '0.00', total: '5600.00' } });
  });

  it('a wrong expected total never reveals whether a phone has ordered', async () => {
    await discount('Premier achat', { customerScope: 'first_order' });
    const customer = { fullName: 'Amina Benali', phone: nextPhone() };
    await place(await shopper(), orderBody({ customer, expectedTotal: '2850.00' })).expect(HttpStatus.CREATED);
    // Two units, so it is not the duplicate of the first order.
    const probe = await place(await shopper(), orderBody({ customer, expectedTotal: '1.00' }, DUO)).expect(HttpStatus.CONFLICT);
    // Answered from the quote without the phone: the same for a new phone and a known one.
    expect(probe.body).toMatchObject({ code: 'price_changed', reason: null, quote: { discountTotal: '500.00', total: '5100.00' } });
  });

  it('an IP blocked for guessing gets its code ignored at order time too, without a new miss', async () => {
    await discount('Réel', { code: 'REALCODE' });
    const limiter = ctx.app.get(CouponGuessLimiter);
    const allow = vi.spyOn(limiter, 'allow').mockResolvedValue(false);
    const recordMiss = vi.spyOn(limiter, 'recordMiss');
    try {
      const shown = await quote(await shopper(), { couponCode: 'REALCODE' });
      expect(shown).toMatchObject({ total: '3100.00', coupon: { status: 'unknown' } });
      recordMiss.mockClear();
      await place(await shopper(), orderBody({ couponCode: 'REALCODE', expectedTotal: '3100.00' })).expect(HttpStatus.CREATED);
      expect(recordMiss).not.toHaveBeenCalled();
      const order = await ctx.prisma.order.findFirstOrThrow();
      expect(order.discountTotal.toFixed(CENTS)).toBe('0.00');
    } finally {
      allow.mockRestore();
      recordMiss.mockRestore();
    }
  });

  it('per-customer limit → already_used', async () => {
    await discount('Une fois', { code: 'ONCE', usageLimitPerCustomer: ONE_USE });
    const customer = { fullName: 'Amina Benali', phone: nextPhone() };
    await place(await shopper(), orderBody({ customer, couponCode: 'ONCE', expectedTotal: '2850.00' })).expect(HttpStatus.CREATED);
    const second = await place(await shopper(), orderBody({ customer, couponCode: 'ONCE', expectedTotal: '5100.00' }, DUO)).expect(HttpStatus.CONFLICT);
    expect(second.body).toMatchObject({ code: 'price_changed', reason: 'already_used' });
  });

  it('expectedTotal missing with a code → 400', async () => {
    await discount('Bienvenue', { code: 'WELCOME10' });
    await place(await shopper(), orderBody({ couponCode: 'WELCOME10' })).expect(HttpStatus.BAD_REQUEST);
    expect(await ctx.prisma.order.count()).toBe(0);
  });

  it('last use goes to one order', async () => {
    const created = await discount('Dernier', { code: 'LAST1', usageLimit: ONE_USE });
    const [first, second] = await Promise.all([
      place(await shopper(), orderBody({ couponCode: 'LAST1', expectedTotal: '2850.00' })),
      place(await shopper(), orderBody({ couponCode: 'LAST1', expectedTotal: '2850.00' })),
    ]);
    expect([first.status, second.status].toSorted((a, b) => a - b)).toEqual([HttpStatus.CREATED, HttpStatus.CONFLICT]);
    const refused = first.status === HttpStatus.CONFLICT ? first : second;
    expect(refused.body).toMatchObject({ code: 'price_changed', reason: 'used_up' });
    expect((await ctx.prisma.discount.findUniqueOrThrow({ where: { id: created.id } })).usageCount).toBe(ONE_USE);
    expect(await ctx.prisma.order.count()).toBe(ONE_USE);
  });

  it('ended campaign re-quotes', async () => {
    const sale = await campaign();
    const who = await shopper();
    expect((await quote(who)).total).toBe('2600.00');
    await ctx.prisma.discount.update({ where: { id: sale.id }, data: { endsAt: new Date(Date.now() - READ_TIME_MS) } });
    lookup.forget();
    const response = await place(who, orderBody({ expectedTotal: '2600.00' })).expect(HttpStatus.CONFLICT);
    expect(response.body).toMatchObject({ code: 'price_changed', quote: { subtotal: '2500.00', total: '3100.00' } });
  });

  it('public order view lists discounts', async () => {
    await discount('Bienvenue', { code: 'WELCOME10' });
    const placed = (await place(await shopper(), orderBody({ couponCode: 'WELCOME10', expectedTotal: '2850.00' })).expect(HttpStatus.CREATED)).body as PlacedOrderResponse;
    const view = (await http().get(`/api/order-access/${placed.orderNumber}`).set(ORDER_TOKEN_HEADER, placed.accessToken ?? '').expect(HttpStatus.OK)).body as OrderPublicView;
    expect(view).toMatchObject({ discountTotal: '250.00', total: '2850.00', discounts: [{ label: 'Bienvenue', amount: '250.00' }] });
  });
});
