import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { AUTH_CSRF_HEADER, type CheckoutQuote, type PlacedOrderResponse } from '@nuvora/contracts';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { QUOTE_MAX_AGE_MS, QuoteTokens } from '../src/modules/checkout/quote-tokens.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService } from '../src/modules/orders/order-creation.service.js';
import { createTestApp, parseSetCookies, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 92;
const COMMUNE_ID = 9201;
const STOCK = 50;
const READ_TIME_MS = 5_000;
const SLOW_CREATE_MS = 1_500;
const IN_FLIGHT_DELAY_MS = 300;
const PHONE_CEILING = 5;
const TWO = 2;
const WEIGHT_GRAMS = 300;
const PHONE_SUFFIX_DIGITS = 4;
const PASSWORD = 'Sturdy-Lantern-2026!';
const CSRF_COOKIE = 'nv_cart_csrf';
const CART_COOKIE = 'nv_cart';

type Shopper = { cookies: Map<string, string>; authorization: string | null };

/** POST /api/checkout/quote and /api/checkout/orders: idempotency, CSRF, anti-abuse, account link. */
describe('Checkout API (e2e)', () => {
  let ctx: TestContext;
  let tokens: QuoteTokens;
  let variantId: string;
  let phoneSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    tokens = ctx.app.get(QuoteTokens);
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.idempotencyKey.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test checkout', nameAr: 'دفع' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Caisse', nameAr: 'صندوق' } });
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
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'checkout-shirt' } },
        variants: { create: { sku: 'SKU-checkout', title: 'Default', price: '2500.00', weightGrams: WEIGHT_GRAMS } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.idempotencyKey.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  /** A browser that has read its cart once (so it holds the CSRF cookie). */
  const shopper = async (): Promise<Shopper> => {
    const response = await http().get('/api/cart');
    return { cookies: parseSetCookies(response), authorization: null };
  };

  const send = (who: Shopper, test: request.Test, options: { csrf?: boolean } = {}): request.Test => {
    const cookieHeader = [...who.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    const withCookies = test.set('Cookie', cookieHeader);
    const withCsrf = options.csrf === false ? withCookies : withCookies.set(AUTH_CSRF_HEADER, who.cookies.get(CSRF_COOKIE) ?? '');
    return who.authorization ? withCsrf.set('Authorization', who.authorization) : withCsrf;
  };

  const nextPhone = (): string => {
    phoneSequence += 1;
    return `0661 22 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`;
  };

  const orderBody = (overrides: Record<string, unknown> = {}) => ({
    source: { type: 'items', items: [{ variantId, quantity: 1 }] },
    locale: 'ar',
    customer: { fullName: 'Amina Benali', phone: nextPhone() },
    destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 200 logements, bloc B' },
    shipping: { deliveryMode: 'home' },
    expectedTotal: '3100.00',
    quoteToken: tokens.issue(Date.now() - READ_TIME_MS),
    ...overrides,
  });

  const place = (who: Shopper, body: object, key: string | null = randomUUID(), options: { csrf?: boolean } = {}) => {
    const test = http().post('/api/checkout/orders');
    return send(who, key ? test.set('Idempotency-Key', key) : test, options).send(body);
  };

  it('quotes from server prices and hands out a quote token that is refused when used too fast', async () => {
    const who = await shopper();
    const response = await send(who, http().post('/api/checkout/quote'))
      .send({ source: { type: 'items', items: [{ variantId, quantity: TWO }] }, locale: 'ar', destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID }, shipping: { deliveryMode: 'home' } })
      .expect(HttpStatus.OK);
    const quote = response.body as CheckoutQuote;
    expect(quote).toMatchObject({ subtotal: '5000.00', shippingFee: '600.00', total: '5600.00', currency: 'DZD', delivery: { providerName: 'Yalidine Express', deliveryMode: 'home', fee: '600.00' } });
    expect(JSON.stringify(quote)).not.toContain('carrierCost');

    const tooFast = await place(who, orderBody({ quoteToken: quote.quoteToken })).expect(HttpStatus.BAD_REQUEST);
    expect(tooFast.body).toMatchObject({ code: 'invalid_request' });
    const expired = await place(who, orderBody({ quoteToken: tokens.issue(Date.now() - QUOTE_MAX_AGE_MS - READ_TIME_MS) })).expect(HttpStatus.CONFLICT);
    expect(expired.body).toMatchObject({ code: 'quote_expired' });
    const forged = await place(who, orderBody({ quoteToken: `${Date.now() - READ_TIME_MS}.abc.def` })).expect(HttpStatus.BAD_REQUEST);
    expect(forged.body).toMatchObject({ code: 'invalid_request' });
    expect(await ctx.prisma.order.count()).toBe(0);
  });

  it('replay identical: same key and body return the stored response, one order', async () => {
    const who = await shopper();
    const key = randomUUID();
    const body = orderBody();
    const first = await place(who, body, key).expect(HttpStatus.CREATED);
    const placed = first.body as PlacedOrderResponse;
    expect(placed).toMatchObject({ duplicate: false, status: 'awaiting_confirmation', total: '3100.00', codAmount: '3100.00', nextStep: 'await_call', delivery: { fee: '600.00' } });
    expect(placed.accessToken).toEqual(expect.any(String));

    const replay = await place(who, body, key).expect(HttpStatus.CREATED);
    expect(replay.body).toEqual(first.body);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(await ctx.prisma.order.count()).toBe(1);
    // The stored response carries the access token: it is kept encrypted.
    const stored = await ctx.prisma.idempotencyKey.findFirstOrThrow();
    expect(JSON.stringify(stored.responseBody)).not.toContain(placed.accessToken);
  });

  it('same key with another body → 422; a missing key → 400', async () => {
    const who = await shopper();
    const key = randomUUID();
    await place(who, orderBody(), key).expect(HttpStatus.CREATED);
    const reused = await place(who, orderBody(), key).expect(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(JSON.stringify(reused.body)).toContain('IDEMPOTENCY_KEY_REUSED');
    await place(who, orderBody(), null).expect(HttpStatus.BAD_REQUEST);
    expect(await ctx.prisma.order.count()).toBe(1);
  });

  it('in flight → 409 while the first attempt runs', async () => {
    const creation = ctx.app.get(OrderCreationService);
    const original = creation.create.bind(creation);
    vi.spyOn(creation, 'create').mockImplementation(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, SLOW_CREATE_MS));
      return original(...args);
    });
    const who = await shopper();
    const key = randomUUID();
    const body = orderBody();
    // Promise.resolve starts the (lazy) supertest request now, without awaiting it.
    const first = Promise.resolve(place(who, body, key));
    await new Promise((resolve) => setTimeout(resolve, IN_FLIGHT_DELAY_MS));
    const second = await place(who, body, key);
    expect(second.status).toBe(HttpStatus.CONFLICT);
    expect(JSON.stringify(second.body)).toContain('IDEMPOTENCY_KEY_IN_USE');
    expect((await first).status).toBe(HttpStatus.CREATED);
    expect(await ctx.prisma.order.count()).toBe(1);
  });

  it('price_changed → 409 with the new quote', async () => {
    const who = await shopper();
    const response = await place(who, orderBody({ expectedTotal: '2900.00' })).expect(HttpStatus.CONFLICT);
    expect(response.body).toMatchObject({ code: 'price_changed', quote: { subtotal: '2500.00', shippingFee: '600.00', total: '3100.00' } });
    expect(await ctx.prisma.order.count()).toBe(0);
  });

  it('honeypot → generic 400, nothing created', async () => {
    const who = await shopper();
    const response = await place(who, orderBody({ website: 'https://spam.example' })).expect(HttpStatus.BAD_REQUEST);
    expect(response.body).toMatchObject({ code: 'invalid_request' });
    expect(await ctx.prisma.order.count()).toBe(0);
  });

  it('throttle per phone: the sixth order within an hour → 429', async () => {
    const who = await shopper();
    const phone = nextPhone();
    await Array.from({ length: PHONE_CEILING }, (_, index) => index + 1).reduce<Promise<unknown>>(
      (previous, quantity) =>
        previous.then(() =>
          place(who, orderBody({ customer: { fullName: 'Amina Benali', phone }, source: { type: 'items', items: [{ variantId, quantity }] }, expectedTotal: undefined }), randomUUID()).expect(HttpStatus.BAD_REQUEST),
        ),
      Promise.resolve(),
    );
    // expectedTotal is required: the loop above proved it; now with the right totals.
    const totals = ['3100.00', '5600.00', '8100.00', '10600.00', '13100.00'];
    await totals.reduce<Promise<unknown>>(
      (previous, expectedTotal, index) =>
        previous.then(() =>
          place(who, orderBody({ customer: { fullName: 'Amina Benali', phone }, source: { type: 'items', items: [{ variantId, quantity: index + 1 }] }, expectedTotal })).expect(HttpStatus.CREATED),
        ),
      Promise.resolve(),
    );
    const sixth = await place(who, orderBody({ customer: { fullName: 'Amina Benali', phone } })).expect(HttpStatus.TOO_MANY_REQUESTS);
    expect(sixth.body).toMatchObject({ code: 'too_many_orders' });
    expect(await ctx.prisma.order.count()).toBe(PHONE_CEILING);
  });

  it('no CSRF → 403', async () => {
    const who = await shopper();
    await place(who, orderBody(), randomUUID(), { csrf: false }).expect(HttpStatus.FORBIDDEN);
    await place({ cookies: new Map(), authorization: null }, orderBody()).expect(HttpStatus.FORBIDDEN);
    expect(await ctx.prisma.order.count()).toBe(0);
  });

  it('a guest cart checks out from its cookie and is converted', async () => {
    const who = await shopper();
    const added = await send(who, http().post('/api/cart/items')).send({ variantId, quantity: TWO }).expect(HttpStatus.CREATED);
    parseSetCookies(added).forEach((value, name) => who.cookies.set(name, value));
    expect(who.cookies.has(CART_COOKIE)).toBe(true);
    // supertest sends cookies whatever their path: check the browser would send the cart cookie to /api/checkout too.
    const setCookies = ([] as string[]).concat(added.headers['set-cookie'] ?? []);
    const cartCookie = setCookies.find((cookie) => cookie.startsWith(`${CART_COOKIE}=`) && !cookie.includes('Expires=Thu, 01 Jan 1970'));
    expect(cartCookie).toContain('Path=/api;');
    const response = await place(who, orderBody({ source: { type: 'cart' }, expectedTotal: '5600.00' })).expect(HttpStatus.CREATED);
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { orderNumber: (response.body as PlacedOrderResponse).orderNumber } });
    expect(order).toMatchObject({ source: 'cart', customerAccountId: null });
    expect(await ctx.prisma.cart.findUniqueOrThrow({ where: { id: order.cartId ?? '' } })).toMatchObject({ status: 'converted' });

    const empty = await place(who, orderBody({ source: { type: 'cart' } })).expect(HttpStatus.CONFLICT);
    expect(empty.body).toMatchObject({ code: 'empty_cart' });
  });

  it('signed-in sets customer_account_id', async () => {
    const account = await ctx.prisma.customerAccount.create({
      data: { email: 'buyer@nuvora.test', fullName: 'Amina Benali', passwordHash: await ctx.app.get(PasswordHasherService).hash(PASSWORD), emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() },
    });
    const login = await http().post('/api/customer/auth/login').send({ email: 'buyer@nuvora.test', password: PASSWORD }).expect(HttpStatus.OK);
    const who = { ...(await shopper()), authorization: `Bearer ${String(login.body.accessToken)}` };
    const response = await place(who, orderBody()).expect(HttpStatus.CREATED);
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { orderNumber: (response.body as PlacedOrderResponse).orderNumber } });
    expect(order.customerAccountId).toBe(account.id);

    await place({ ...who, authorization: 'Bearer not-a-token' }, orderBody()).expect(HttpStatus.UNAUTHORIZED);
  });
});
