import { HttpStatus } from '@nestjs/common';
import { ORDER_TOKEN_HEADER, type OrderPublicView } from '@nuvora/contracts';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext, type PlacedOrder } from '../src/modules/orders/order-creation.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { createTestApp, createUser, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 91;
const COMMUNE_ID = 9101;
const STOCK = 20;
const TWO = 2;
const ONE_SECOND_MS = 1000;
const PHONE_SUFFIX_DIGITS = 4;
const PASSWORD = 'Sturdy-Lantern-2026!';
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.8', userAgent: 'test-agent' };
/** Fields that exist on the order but must never reach its customer. */
const INTERNAL_FIELDS = ['shippingCost', 'carrierCost', 'unitCost', 'riskScore', 'riskLevel', 'holdReason', 'assignedAgent', 'ipAddress', 'ipHash', 'userAgent', 'accessTokenHash', 'notes', 'customerId', 'cancelReason', 'idempotencyKey', '"id"'];

/** GET /order-access/:n, POST /order-access/:n/cancel, GET/POST /customer/me/orders/:n[/cancel]. */
describe('Order access (e2e)', () => {
  let ctx: TestContext;
  let orders: OrderCreationService;
  let transitions: OrderTransitionService;
  let variantId: string;
  let staffId: string;
  let phoneSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    orders = ctx.app.get(OrderCreationService);
    transitions = ctx.app.get(OrderTransitionService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test accès', nameAr: 'وصول' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Accès centre', nameAr: 'مركز' } });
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
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'access-shirt' } },
        variants: { create: { sku: 'SKU-access', title: 'Default', price: '2500.00', costPrice: '1200.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    staffId = (await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' })).id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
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

  const place = async (context: CreationContext = GUEST): Promise<PlacedOrder> => {
    phoneSequence += 1;
    return orders.create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 77 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 200 logements, bloc B' },
        shipping: { deliveryMode: 'home' },
        note: 'Appelez après 17 h',
      },
      context,
    );
  };

  const asGuest = (orderNumber: string, token: string | null) => {
    const test = http().get(`/api/order-access/${orderNumber}`);
    return token ? test.set(ORDER_TOKEN_HEADER, token) : test;
  };
  const cancelAsGuest = (orderNumber: string, token: string, body: object = {}) => http().post(`/api/order-access/${orderNumber}/cancel`).set(ORDER_TOKEN_HEADER, token).send(body);
  const confirm = (orderId: string) => transitions.apply({ orderId, action: 'confirm', actor: { type: 'system' } });
  const reservedNow = async () => (await ctx.app.get(InventoryService).levels([variantId])).get(variantId)?.reserved;

  const signIn = async (email: string): Promise<{ id: string; authorization: string }> => {
    const account = await ctx.prisma.customerAccount.create({
      data: { email, fullName: 'Amina Benali', passwordHash: await ctx.app.get(PasswordHasherService).hash(PASSWORD), emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() },
    });
    const login = await http().post('/api/customer/auth/login').send({ email, password: PASSWORD }).expect(HttpStatus.OK);
    return { id: account.id, authorization: `Bearer ${String(login.body.accessToken)}` };
  };

  it('valid token: the order as its customer sees it', async () => {
    const placed = await place();
    const response = await asGuest(placed.orderNumber, placed.accessToken).expect(HttpStatus.OK);
    const view = response.body as OrderPublicView;
    expect(view).toMatchObject({
      orderNumber: placed.orderNumber,
      status: 'awaiting_confirmation',
      subtotal: '2500.00',
      shippingFee: '600.00',
      total: '3100.00',
      codAmount: '3100.00',
      currency: 'DZD',
      canCancel: true,
      note: 'Appelez après 17 h',
      delivery: { mode: 'home', providerName: 'Yalidine Express', fullName: 'Amina Benali', wilayaName: 'Test accès', communeName: 'Accès centre', addressLine: 'Cité 200 logements, bloc B', stopDesk: null },
      items: [{ title: 'قميص', quantity: 1, unitPrice: '2500.00', lineTotal: '2500.00' }],
      timeline: [{ status: 'awaiting_confirmation' }],
    });
  });

  it("other order's token → 404, like an unknown order, a missing token or a malformed number", async () => {
    const first = await place();
    const second = await place();
    const other = await asGuest(first.orderNumber, second.accessToken).expect(HttpStatus.NOT_FOUND);
    const unknown = await asGuest('NV-2026-999999', first.accessToken).expect(HttpStatus.NOT_FOUND);
    const missing = await asGuest(first.orderNumber, null).expect(HttpStatus.NOT_FOUND);
    const malformed = await asGuest('not-an-order', first.accessToken).expect(HttpStatus.NOT_FOUND);
    [unknown, missing, malformed].forEach((response) => expect(response.body).toEqual(other.body));
    expect(other.body).toMatchObject({ code: 'order_not_found' });
  });

  it('own orders only: an account reads and cancels its orders, never a guest order or another account’s', async () => {
    const amina = await signIn('amina@nuvora.test');
    const karim = await signIn('karim@nuvora.test');
    const mine = await place({ ...GUEST, actor: { type: 'customer', customerAccountId: amina.id } });
    const guestOrder = await place();

    const own = await http().get(`/api/customer/me/orders/${mine.orderNumber}`).set('Authorization', amina.authorization).expect(HttpStatus.OK);
    expect((own.body as OrderPublicView).orderNumber).toBe(mine.orderNumber);
    await http().get(`/api/customer/me/orders/${mine.orderNumber}`).set('Authorization', karim.authorization).expect(HttpStatus.NOT_FOUND);
    // Same phone or not, a guest order is not the account's.
    await http().get(`/api/customer/me/orders/${guestOrder.orderNumber}`).set('Authorization', amina.authorization).expect(HttpStatus.NOT_FOUND);
    await http().post(`/api/customer/me/orders/${mine.orderNumber}/cancel`).set('Authorization', karim.authorization).send({}).expect(HttpStatus.NOT_FOUND);
    await http().get(`/api/customer/me/orders/${mine.orderNumber}`).expect(HttpStatus.UNAUTHORIZED);

    const cancelled = await http().post(`/api/customer/me/orders/${mine.orderNumber}/cancel`).set('Authorization', amina.authorization).send({ reason: 'changed_mind' }).expect(HttpStatus.OK);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', canCancel: false });
    const history = await ctx.prisma.orderStatusHistory.findFirstOrThrow({ where: { order: { orderNumber: mine.orderNumber }, toValue: 'cancelled' } });
    expect(history).toMatchObject({ source: 'customer', customerAccountId: amina.id, reasonCode: 'changed_mind' });
  });

  it('cancel allowed only per T3/T6: awaiting, or confirmed with no live shipment', async () => {
    // T3: awaiting confirmation → cancelled, the reservation is released.
    const awaiting = await place();
    expect(await reservedNow()).toBe(1);
    const cancelled = await cancelAsGuest(awaiting.orderNumber, awaiting.accessToken ?? '').expect(HttpStatus.OK);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', canCancel: false, timeline: [{ status: 'awaiting_confirmation' }, { status: 'cancelled' }] });
    expect(await reservedNow()).toBe(0);
    await cancelAsGuest(awaiting.orderNumber, awaiting.accessToken ?? '').expect(HttpStatus.CONFLICT);

    // T6: confirmed, nothing at a carrier → allowed.
    const confirmed = await place();
    await confirm(confirmed.orderId);
    expect((await asGuest(confirmed.orderNumber, confirmed.accessToken).expect(HttpStatus.OK)).body).toMatchObject({ status: 'confirmed', canCancel: true });
    await cancelAsGuest(confirmed.orderNumber, confirmed.accessToken ?? '', { reason: 'delay' }).expect(HttpStatus.OK);

    // Confirmed but a shipment is live → not for the customer.
    const shipping = await place();
    await confirm(shipping.orderId);
    const providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    await ctx.prisma.shipment.create({ data: { orderId: shipping.orderId, providerId, deliveryMode: 'home', status: 'pending_creation', idempotencyKey: `shipment:${shipping.orderId}` } });
    expect((await asGuest(shipping.orderNumber, shipping.accessToken).expect(HttpStatus.OK)).body).toMatchObject({ canCancel: false });
    const refused = await cancelAsGuest(shipping.orderNumber, shipping.accessToken ?? '').expect(HttpStatus.CONFLICT);
    expect(refused.body).toMatchObject({ code: 'live_shipment' });

    // Preparing: staff only.
    const preparing = await place();
    await confirm(preparing.orderId);
    await transitions.apply({ orderId: preparing.orderId, action: 'start_preparing', actor: { type: 'staff', user: { id: staffId, permissions: new Set(['orders.write']) } } });
    expect((await asGuest(preparing.orderNumber, preparing.accessToken).expect(HttpStatus.OK)).body).toMatchObject({ status: 'preparing', canCancel: false });
    const tooLate = await cancelAsGuest(preparing.orderNumber, preparing.accessToken ?? '').expect(HttpStatus.CONFLICT);
    expect(tooLate.body).toMatchObject({ code: 'transition_not_allowed' });

    // Staff-only reasons are refused.
    const other = await place();
    await cancelAsGuest(other.orderNumber, other.accessToken ?? '', { reason: 'fraud' }).expect(HttpStatus.BAD_REQUEST);
  });

  it('no internal fields: no cost, risk, notes, agent, IP or ids', async () => {
    const placed = await place();
    await ctx.prisma.orderNote.create({ data: { orderId: placed.orderId, body: 'Client suspect, vérifier', authorId: staffId } });
    const response = await asGuest(placed.orderNumber, placed.accessToken).expect(HttpStatus.OK);
    const text = JSON.stringify(response.body);
    INTERNAL_FIELDS.forEach((field) => expect(text).not.toContain(field));
    expect(text).not.toContain('Client suspect');
    expect(text).not.toContain('1200.00');
    expect(text).not.toContain('450.00');
    expect(text).not.toContain(placed.orderId);
    expect(text).not.toContain(variantId);
  });

  it('a Buy Now order of TWO items shows the quantity and line total', async () => {
    phoneSequence += 1;
    const placed = await orders.create(
      {
        source: { type: 'items', items: [{ variantId, quantity: TWO }] },
        locale: 'ar',
        customer: { fullName: 'Amina Benali', phone: `0555 77 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    const view = (await asGuest(placed.orderNumber, placed.accessToken).expect(HttpStatus.OK)).body as OrderPublicView;
    expect(view.items).toEqual([expect.objectContaining({ quantity: TWO, lineTotal: '5000.00' })]);
    expect(view).toMatchObject({ locale: 'ar', note: null, delivery: { addressLine: null } });
  });
});
