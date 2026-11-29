import { HttpStatus } from '@nestjs/common';
import { ORDER_TOKEN_HEADER, type PhoneCodeSent } from '@nuvora/contracts';
import request from 'supertest';
import { PhoneVerificationStartHandler } from '../src/modules/confirmation/phone-verification-start.handler.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { SmsTransport, type OutgoingTextMessage } from '../src/modules/notifications/channels/channel-transport.js';
import { MessageChannels } from '../src/modules/notifications/channels/message-channels.js';
import { OrderCreationService, type CreationContext, type PlacedOrder } from '../src/modules/orders/order-creation.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 87;
const COMMUNE_ID = 8701;
const STOCK = 50;
const ONE_SECOND_MS = 1000;
const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 3_600_000;
/** Request time between reading the clock and the server computing expiresAt. */
const CLOCK_TOLERANCE_MS = 5_000;
const PHONE_SUFFIX_DIGITS = 4;
// A SHA-256 HMAC in hex. Matches 64 lowercase hex characters; rejects "042817" and upper-case hex.
// https://regex101.com/?flavor=javascript&regex=%5E%5B0-9a-f%5D%7B64%7D%24&testString=042817
const HMAC_HEX = /^[0-9a-f]{64}$/;
const THREE = 3;
const TWO = 2;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.12', userAgent: 'test-agent' };
// The code inside a sent message. Matches "est 042817." → "042817"; ignores the order number's digits (NV-2026-000123).
// https://regex101.com/?flavor=javascript&regex=(%3F%3C!%5B%5Cd-%5D)%5Cd%7B6%7D(%3F!%5Cd)&testString=NUVORA%20%3A%20code%20pour%20la%20commande%20NV-2026-000123%20est%20042817.
const SENT_CODE = /(?<![\d-])\d{6}(?!\d)/;

/** Phone verification codes: POST /order-access/:n/phone-code and /phone-code/verify (task C6). */
describe('Phone verification (e2e)', () => {
  let ctx: TestContext;
  let variantId: string;
  let phoneSequence = 0;
  let sent: OutgoingTextMessage[] = [];
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    sent = [];
    vi.restoreAllMocks();
    vi.spyOn(ctx.app.get(SmsTransport), 'send').mockImplementation(async (message) => {
      sent.push(message);
      return { providerMessageId: null };
    });
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test codes', nameAr: 'رموز' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Codes centre', nameAr: 'مركز' } });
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
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'code-shirt' } },
        variants: { create: { sku: 'SKU-code', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  /** No SMS provider exists yet, so a ready channel and the mode are installed directly (the settings API refuses both). */
  const enableVerification = async (values: Record<string, unknown> = {}) => {
    vi.spyOn(ctx.app.get(MessageChannels), 'firstReady').mockResolvedValue('sms');
    const rows = Object.entries({ mode: 'optional', ...values }).map(([key, value]) => ({ namespace: 'phone_verification', key, value: value as never }));
    await ctx.prisma.storeSetting.createMany({ data: rows });
  };

  /** `quantity` keeps orders from the same phone apart (the duplicate guard returns the earlier order otherwise). */
  const place = async (phone?: string, quantity = 1): Promise<PlacedOrder & { accessToken: string }> => {
    phoneSequence += 1;
    const placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: phone ?? `0555 66 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 100 logements' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    if (!placed.accessToken) throw new Error('expected a new order with its token');
    return { ...placed, accessToken: placed.accessToken };
  };

  const askCode = (order: { orderNumber: string; accessToken: string }) => http().post(`/api/order-access/${order.orderNumber}/phone-code`).set(ORDER_TOKEN_HEADER, order.accessToken);
  const verify = (order: { orderNumber: string; accessToken: string }, code: string) =>
    http().post(`/api/order-access/${order.orderNumber}/phone-code/verify`).set(ORDER_TOKEN_HEADER, order.accessToken).send({ code });
  const lastCode = (): string => {
    const match = SENT_CODE.exec(sent.at(-1)?.body ?? '');
    if (!match) throw new Error('no code was sent');
    return match[0];
  };
  const wrongCodeFor = (code: string): string => (code === '000000' ? '111111' : '000000');
  const allowResend = (orderId: string) => ctx.prisma.confirmationChallenge.updateMany({ where: { orderId }, data: { lastSentAt: new Date(Date.now() - ONE_HOUR_MS) } });

  it('no provider: start refused, nothing sent, nothing stored', async () => {
    await ctx.prisma.storeSetting.create({ data: { namespace: 'phone_verification', key: 'mode', value: 'optional' } });
    const order = await place();

    const response = await askCode(order).expect(HttpStatus.CONFLICT);
    expect(response.body.code).toBe('phone_verification_unavailable');
    expect(sent).toHaveLength(0);
    expect(await ctx.prisma.confirmationChallenge.count()).toBe(0);
  });

  it('mode off (the default) refuses even with a provider', async () => {
    vi.spyOn(ctx.app.get(MessageChannels), 'firstReady').mockResolvedValue('sms');
    const order = await place();

    expect((await askCode(order).expect(HttpStatus.CONFLICT)).body.code).toBe('phone_verification_unavailable');
    expect(sent).toHaveLength(0);
  });

  it('wrong or missing token: the same 404 as an unknown order', async () => {
    await enableVerification();
    const order = await place();

    await http().post(`/api/order-access/${order.orderNumber}/phone-code`).set(ORDER_TOKEN_HEADER, 'not-the-token').expect(HttpStatus.NOT_FOUND);
    await http().post(`/api/order-access/${order.orderNumber}/phone-code`).expect(HttpStatus.NOT_FOUND);
    await http().post('/api/order-access/NV-2026-999999/phone-code').set(ORDER_TOKEN_HEADER, order.accessToken).expect(HttpStatus.NOT_FOUND);
    expect(sent).toHaveLength(0);
  });

  it('correct code sets phone_verified_at without confirming', async () => {
    await enableVerification();
    const order = await place();

    const started = (await askCode(order).expect(HttpStatus.ACCEPTED)).body as PhoneCodeSent;
    expect(started).toMatchObject({ channel: 'sms', sendsLeft: TWO });
    expect(sent).toHaveLength(1);
    const stored = await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.orderId }, select: { shippingPhoneE164: true } });
    expect(sent[0]).toMatchObject({ to: stored.shippingPhoneE164, locale: 'fr' });
    expect(sent[0].body).toContain(order.orderNumber);

    const response = await verify(order, lastCode()).expect(HttpStatus.OK);
    expect(response.body.phoneVerified).toBe(true);

    const row = await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
    expect(row.phoneVerifiedAt).not.toBeNull();
    expect(row.status).toBe('awaiting_confirmation');
    expect(row.confirmationStatus).not.toBe('confirmed');
    expect(row.confirmationMethod).toBeNull();
    expect((await ctx.prisma.confirmationChallenge.findFirstOrThrow({ where: { orderId: order.orderId } })).status).toBe('verified');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'order.phone_verified', entityId: order.orderId } })).toBe(1);

    // Verified once: no further code is sent.
    expect((await askCode(order).expect(HttpStatus.CONFLICT)).body.code).toBe('phone_already_verified');
  });

  it('lock after maxAttempts (set to 3): even the right code is refused, no new code', async () => {
    await enableVerification({ maxAttempts: THREE });
    const order = await place();
    await askCode(order).expect(HttpStatus.ACCEPTED);
    const code = lastCode();
    const wrong = wrongCodeFor(code);

    expect((await verify(order, wrong).expect(HttpStatus.BAD_REQUEST)).body).toMatchObject({ code: 'invalid_code', attemptsLeft: TWO });
    expect((await verify(order, wrong).expect(HttpStatus.BAD_REQUEST)).body).toMatchObject({ code: 'invalid_code', attemptsLeft: 1 });
    expect((await verify(order, wrong).expect(HttpStatus.TOO_MANY_REQUESTS)).body.code).toBe('code_locked');
    expect((await verify(order, code).expect(HttpStatus.TOO_MANY_REQUESTS)).body.code).toBe('code_locked');

    await allowResend(order.orderId);
    expect((await askCode(order).expect(HttpStatus.TOO_MANY_REQUESTS)).body.code).toBe('code_locked');
    expect(sent).toHaveLength(1);
    expect((await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.orderId } })).phoneVerifiedAt).toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'order.phone_code_locked', entityId: order.orderId } })).toBe(1);
  });

  it('parallel wrong guesses never exceed maxAttempts', async () => {
    await enableVerification({ maxAttempts: THREE });
    const order = await place();
    await askCode(order).expect(HttpStatus.ACCEPTED);
    const wrong = wrongCodeFor(lastCode());
    const guesses = 6;

    await Promise.all(Array.from({ length: guesses }, async () => verify(order, wrong)));
    const challenge = await ctx.prisma.confirmationChallenge.findFirstOrThrow({ where: { orderId: order.orderId } });
    expect(challenge.attempts).toBe(THREE);
    expect(challenge.status).toBe('locked');
  });

  it('expiry: an expired code is refused, a new one works', async () => {
    await enableVerification();
    const order = await place();
    await askCode(order).expect(HttpStatus.ACCEPTED);
    const stale = lastCode();
    await ctx.prisma.confirmationChallenge.updateMany({ where: { orderId: order.orderId }, data: { expiresAt: new Date(Date.now() - ONE_SECOND_MS) } });

    expect((await verify(order, stale).expect(HttpStatus.CONFLICT)).body.code).toBe('code_expired');
    expect((await ctx.prisma.confirmationChallenge.findFirstOrThrow({ where: { orderId: order.orderId } })).status).toBe('expired');

    await askCode(order).expect(HttpStatus.ACCEPTED);
    await verify(order, lastCode()).expect(HttpStatus.OK);
  });

  it('code lifetime comes from codeTtlMinutes', async () => {
    const ttlMinutes = 2;
    await enableVerification({ codeTtlMinutes: ttlMinutes });
    const order = await place();
    const before = Date.now();
    const started = (await askCode(order).expect(HttpStatus.ACCEPTED)).body as PhoneCodeSent;

    const lifetime = new Date(started.expiresAt).getTime() - before;
    const expectedMs = ttlMinutes * ONE_MINUTE_MS;
    expect(lifetime).toBeGreaterThan(expectedMs - CLOCK_TOLERANCE_MS);
    expect(lifetime).toBeLessThanOrEqual(expectedMs + CLOCK_TOLERANCE_MS);
  });

  it('resend limits: delay between sends, sends per order, new code replaces the old one', async () => {
    await enableVerification({ maxSendsPerOrder: TWO });
    const order = await place();
    await askCode(order).expect(HttpStatus.ACCEPTED);
    const first = lastCode();

    const early = await askCode(order).expect(HttpStatus.TOO_MANY_REQUESTS);
    expect(early.body.code).toBe('code_resend_too_soon');
    expect(early.body.retryAfterSeconds).toBeGreaterThan(0);

    await allowResend(order.orderId);
    expect(((await askCode(order).expect(HttpStatus.ACCEPTED)).body as PhoneCodeSent).sendsLeft).toBe(0);
    const second = lastCode();
    expect(await ctx.prisma.confirmationChallenge.count({ where: { orderId: order.orderId } })).toBe(1);

    await allowResend(order.orderId);
    expect((await askCode(order).expect(HttpStatus.TOO_MANY_REQUESTS)).body.code).toBe('code_send_limit');
    expect(sent).toHaveLength(TWO);

    if (first !== second) await verify(order, first).expect(HttpStatus.BAD_REQUEST);
    await verify(order, second).expect(HttpStatus.OK);
  });

  it('resend limits: sends per phone per day over all its orders', async () => {
    await enableVerification({ maxSendsPerPhonePerDay: TWO });
    const phone = '0555 44 1234';
    const first = await place(phone);
    const second = await place('0555441234', TWO);
    const third = await place('+213555441234', THREE);

    await askCode(first).expect(HttpStatus.ACCEPTED);
    await askCode(second).expect(HttpStatus.ACCEPTED);
    expect((await askCode(third).expect(HttpStatus.TOO_MANY_REQUESTS)).body.code).toBe('code_send_limit');
    expect(sent).toHaveLength(TWO);
  });

  it('code stored only as HMAC: never in the row, the audit log or the API answer', async () => {
    await enableVerification();
    const order = await place();
    const response = await askCode(order).expect(HttpStatus.ACCEPTED);
    const code = lastCode();

    expect(JSON.stringify(response.body)).not.toContain(code);
    const challenge = await ctx.prisma.confirmationChallenge.findFirstOrThrow({ where: { orderId: order.orderId } });
    expect(challenge.codeHash).toMatch(HMAC_HEX);
    expect(challenge.codeHash).not.toContain(code);
    const audits = await ctx.prisma.auditLog.findMany({ where: { entityId: order.orderId } });
    expect(audits.some((entry) => entry.action === 'order.phone_code_sent')).toBe(true);
    expect(JSON.stringify(audits.map((entry) => [entry.before, entry.after]))).not.toContain(code);
  });

  it('a confirmed or cancelled order needs no code', async () => {
    await enableVerification();
    const order = await place();
    await http().post(`/api/order-access/${order.orderNumber}/cancel`).set(ORDER_TOKEN_HEADER, order.accessToken).send({}).expect(HttpStatus.OK);

    expect((await askCode(order).expect(HttpStatus.CONFLICT)).body.code).toBe('phone_verification_closed');
    expect(sent).toHaveLength(0);
  });

  it('a code the provider could not send is withdrawn (502), nothing stays active', async () => {
    await enableVerification();
    vi.spyOn(ctx.app.get(SmsTransport), 'send').mockRejectedValue(new Error('provider down'));
    const order = await place();

    expect((await askCode(order).expect(HttpStatus.BAD_GATEWAY)).body.code).toBe('code_not_sent');
    expect(await ctx.prisma.confirmationChallenge.count({ where: { orderId: order.orderId, status: 'active' } })).toBe(0);
  });

  it('outbox phone_verification.start sends one code, a replay sends none', async () => {
    await enableVerification();
    const order = await place();
    const handler = ctx.app.get(PhoneVerificationStartHandler);
    const message = { id: '1', topic: 'phone_verification.start', aggregateType: 'order', aggregateId: order.orderId, payload: { orderId: order.orderId }, attempt: 1 };

    await handler.handle(message);
    await handler.handle({ ...message, attempt: TWO });
    expect(sent).toHaveLength(1);
  });

  it('outbox phone_verification.start with no provider: given up quietly, nothing sent', async () => {
    const order = await place();
    const handler = ctx.app.get(PhoneVerificationStartHandler);

    await expect(handler.handle({ id: '1', topic: 'phone_verification.start', aggregateType: 'order', aggregateId: order.orderId, payload: { orderId: order.orderId }, attempt: 1 })).resolves.toBeUndefined();
    expect(sent).toHaveLength(0);
    expect(await ctx.prisma.confirmationChallenge.count()).toBe(0);
  });
});
