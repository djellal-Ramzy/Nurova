import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { AUTH_CSRF_HEADER, type AttributionReport, type PlacedOrderResponse, type ShipmentView } from '@nuvora/contracts';
import request from 'supertest';
import { QuoteTokens } from '../src/modules/checkout/quote-tokens.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { bearer, createTestApp, createUser, login, parseSetCookies, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 81;
const COMMUNE_ID = 8101;
const STOCK = 50;
const READ_TIME_MS = 5_000;
const ONE_DAY_MS = 86_400_000;
const PHONE_SUFFIX_DIGITS = 4;
const MAX_VALUE_LENGTH_PLUS = 1000;
const OVERSIZED = 'x'.repeat(MAX_VALUE_LENGTH_PLUS);
const MAX_VALUE_LENGTH = 200;
const TWO = 2;
const CSRF_COOKIE = 'nv_cart_csrf';

/** UTM and click-id attribution stored with the order, consent-aware; the report (task G1). */
describe('Ad attribution (e2e)', () => {
  let ctx: TestContext;
  let tokens: QuoteTokens;
  let variantId: string;
  let manager: string;
  let phoneSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    tokens = ctx.app.get(QuoteTokens);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.idempotencyKey.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test attribution', nameAr: 'إسناد' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Attribution centre', nameAr: 'مركز' } });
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
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'attribution-shirt' } },
        variants: { create: { sku: 'SKU-attr', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'attribution@nuvora.test' })));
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

  /** Places one order through the public checkout, as a browser would. */
  const place = async (extra: Record<string, unknown>): Promise<{ orderId: string; orderNumber: string }> => {
    const cart = await http().get('/api/cart');
    const cookies = parseSetCookies(cart);
    phoneSequence += 1;
    const response = await http()
      .post('/api/checkout/orders')
      .set('Cookie', [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; '))
      .set(AUTH_CSRF_HEADER, cookies.get(CSRF_COOKIE) ?? '')
      .set('Idempotency-Key', randomUUID())
      .send({
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'ar',
        customer: { fullName: 'Amina Benali', phone: `0661 33 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 300 logements, bloc C' },
        shipping: { deliveryMode: 'home' },
        expectedTotal: '3100.00',
        quoteToken: tokens.issue(Date.now() - READ_TIME_MS),
        ...extra,
      })
      .expect(HttpStatus.CREATED);
    const placed = response.body as PlacedOrderResponse;
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { orderNumber: placed.orderNumber }, select: { id: true } });
    return { orderId: order.id, orderNumber: placed.orderNumber };
  };

  const attributionOf = (orderId: string) => ctx.prisma.orderAttribution.findUnique({ where: { orderId } });

  it('unknown keys dropped, values truncated, landing path and referrer reduced', async () => {
    const { orderId } = await place({
      attribution: {
        firstTouch: { utm_source: 'google', utm_medium: 'cpc', landing_path: '/ar/products/shirt?utm_source=google&phone=0661223344', referrer_host: 'https://www.google.com/search?q=shirt', at: '2026-11-01T09:00:00Z' },
        lastTouch: { utm_source: 'facebook', utm_campaign: OVERSIZED, fbclid: 'IwAR-abc', phone: '0661223344', email: 'a@b.dz', nested: { x: 1 } },
        somethingElse: 'dropped',
      },
    });

    const row = await attributionOf(orderId);
    expect(row).toMatchObject({ source: 'facebook', medium: null, fbclid: 'IwAR-abc', landingPath: '/ar/products/shirt', referrerHost: 'www.google.com' });
    expect(row?.campaign).toHaveLength(MAX_VALUE_LENGTH);
    expect(row?.lastTouch).not.toHaveProperty('phone');
    expect(row?.lastTouch).not.toHaveProperty('email');
    expect(row?.lastTouch).not.toHaveProperty('nested');
    expect(JSON.stringify(row)).not.toContain('0661223344');
  });

  it('fbp/fbc/ttp only with ads consent; the consent is recorded', async () => {
    const ids = { fbp: 'fb.1.1700000000000.111', fbc: 'fb.1.1700000000000.IwAR', ttp: 'ttp-abc' };
    const without = await place({ attribution: { lastTouch: { utm_source: 'meta' }, ...ids }, consent: { ads: false } });
    const withConsent = await place({ attribution: { lastTouch: { utm_source: 'meta' }, ...ids }, consent: { ads: true, marketing: true } });
    const noConsentField = await place({ attribution: { lastTouch: { utm_source: 'meta' }, ...ids } });

    expect(await attributionOf(without.orderId)).toMatchObject({ fbp: null, fbc: null, ttp: null });
    expect(await attributionOf(noConsentField.orderId)).toMatchObject({ fbp: null, fbc: null, ttp: null });
    expect(await attributionOf(withConsent.orderId)).toMatchObject(ids);
    const records = await ctx.prisma.consentRecord.findMany({ where: { source: 'checkout' }, orderBy: { createdAt: 'asc' } });
    expect(records.map((record) => record.purposes)).toEqual([
      { ads: false, marketing_messages: false },
      { ads: true, marketing_messages: true },
    ]);
  });

  it('first touch kept as it was; no campaign data → no attribution row; invalid shapes refused or ignored', async () => {
    const { orderId } = await place({ attribution: { firstTouch: { utm_source: 'tiktok', at: '2026-10-01T08:00:00Z' }, lastTouch: { utm_source: 'google' } } });
    const row = await attributionOf(orderId);
    expect(row?.firstTouch).toEqual({ utm_source: 'tiktok', at: '2026-10-01T08:00:00.000Z' });
    expect(row?.source).toBe('google');

    const bare = await place({ attribution: { firstTouch: { at: '2026-10-01T08:00:00Z' } } });
    expect(await attributionOf(bare.orderId)).toBeNull();
    const none = await place({});
    expect(await attributionOf(none.orderId)).toBeNull();

    // Not an object: refused like any malformed body, nothing created.
    const before = await ctx.prisma.order.count();
    const cart = await http().get('/api/cart');
    const cookies = parseSetCookies(cart);
    await http()
      .post('/api/checkout/orders')
      .set('Cookie', [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; '))
      .set(AUTH_CSRF_HEADER, cookies.get(CSRF_COOKIE) ?? '')
      .set('Idempotency-Key', randomUUID())
      .send({ attribution: 'utm_source=x', consent: { ads: 'yes' } })
      .expect(HttpStatus.BAD_REQUEST);
    expect(await ctx.prisma.order.count()).toBe(before);
  });

  it('report: per source and campaign, delivered counted once (even after a return), direct for no campaign', async () => {
    const delivered = await place({ attribution: { lastTouch: { utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'winter' } } });
    await place({ attribution: { lastTouch: { utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'winter' } } });
    await place({});

    const transitions = ctx.app.get(OrderTransitionService);
    await transitions.apply({ orderId: delivered.orderId, action: 'confirm', actor: { type: 'system' } });
    const shipment = (await http().post(`/api/orders/${delivered.orderId}/shipments/manual`).set('Authorization', manager).send({ trackingNumber: 'ATTR-1' }).expect(HttpStatus.CREATED)).body as ShipmentView;
    await http().post(`/api/shipments/${shipment.id}/status`).set('Authorization', manager).send({ status: 'delivered' }).expect(HttpStatus.OK);
    // Returned after delivery: still delivered once in the report, and counted as returned.
    const created = await http().post(`/api/orders/${delivered.orderId}/returns`).set('Authorization', manager).send({ reason: 'changed_mind', items: [{ orderItemId: (await ctx.prisma.orderItem.findFirstOrThrow({ where: { orderId: delivered.orderId } })).id, quantity: 1 }] }).expect(HttpStatus.CREATED);
    await http().post(`/api/returns/${(created.body as { id: string }).id}/receive`).set('Authorization', manager).send({}).expect(HttpStatus.OK);

    const report = (await http().get('/api/reports/attribution').set('Authorization', manager).expect(HttpStatus.OK)).body as AttributionReport;
    expect(report.rows).toEqual(
      expect.arrayContaining([
        { source: 'facebook', medium: 'paid', campaign: 'winter', orders: TWO, confirmed: 1, delivered: 1, returned: 1, cancelled: 0, deliveredRevenue: '3100.00' },
        { source: 'direct', medium: null, campaign: null, orders: 1, confirmed: 0, delivered: 0, returned: 0, cancelled: 0, deliveredRevenue: '0.00' },
      ]),
    );

    const past = (await http().get(`/api/reports/attribution?from=${new Date(Date.now() - TWO * ONE_DAY_MS).toISOString()}&to=${new Date(Date.now() - ONE_DAY_MS).toISOString()}`).set('Authorization', manager).expect(HttpStatus.OK)).body as AttributionReport;
    expect(past.rows).toEqual([]);
    await http().get('/api/reports/attribution?from=2026-12-31T00:00:00Z&to=2026-01-01T00:00:00Z').set('Authorization', manager).expect(HttpStatus.BAD_REQUEST);
    await http().get('/api/reports/attribution').expect(HttpStatus.UNAUTHORIZED);
  });
});
