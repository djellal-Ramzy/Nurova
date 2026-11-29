import { HttpStatus } from '@nestjs/common';
import { ORDER_TOKEN_HEADER } from '@nuvora/contracts';
import request from 'supertest';
import { AutoConfirmationService } from '../src/modules/confirmation/auto-confirmation.service.js';
import { ConfirmationExpiryService } from '../src/modules/confirmation/confirmation-expiry.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { SmsTransport, type OutgoingTextMessage } from '../src/modules/notifications/channels/channel-transport.js';
import { MessageChannels } from '../src/modules/notifications/channels/message-channels.js';
import { OrderCreationService, type CreationContext, type PlacedOrder } from '../src/modules/orders/order-creation.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { OutboxWorker } from '../src/modules/outbox/outbox-worker.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 86;
const COMMUNE_ID = 8601;
const STOCK = 50;
const ONE_SECOND_MS = 1000;
const ONE_HOUR_MS = 3_600_000;
const TWO_HOURS_MS = 7_200_000;
const MONEY_DECIMALS = 2;
const PHONE_SUFFIX_DIGITS = 4;
const THREE = 3;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.13', userAgent: 'test-agent' };
// The code inside a sent message. Matches "est 042817." → "042817"; ignores the order number's digits (NV-2026-000123).
// https://regex101.com/?flavor=javascript&regex=(%3F%3C!%5B%5Cd-%5D)%5Cd%7B6%7D(%3F!%5Cd)&testString=NUVORA%20%3A%20code%20pour%20la%20commande%20NV-2026-000123%20est%20042817.
const SENT_CODE = /(?<![\d-])\d{6}(?!\d)/;

/** Auto-confirmation policy and expiry of unconfirmed orders (task C7). */
describe('Auto-confirmation and expiry (e2e)', () => {
  let ctx: TestContext;
  let policy: AutoConfirmationService;
  let expiry: ConfirmationExpiryService;
  let variantId: string;
  let phoneSequence = 0;
  let sent: OutgoingTextMessage[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    policy = ctx.app.get(AutoConfirmationService);
    expiry = ctx.app.get(ConfirmationExpiryService);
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
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test auto', nameAr: 'آلي' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Auto centre', nameAr: 'مركز' } });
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
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'auto-shirt' } },
        variants: { create: { sku: 'SKU-auto', title: 'Default', price: '2500.00' } },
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

  const setSettings = async (namespace: string, values: Record<string, unknown>) => {
    await ctx.prisma.storeSetting.createMany({ data: Object.entries(values).map(([key, value]) => ({ namespace, key, value: value as never })) });
  };

  const place = async (): Promise<PlacedOrder & { accessToken: string }> => {
    phoneSequence += 1;
    const placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 33 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 50 logements' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    if (!placed.accessToken) throw new Error('expected a new order with its token');
    return { ...placed, accessToken: placed.accessToken };
  };

  /** A low-risk customer with `delivered` earlier deliveries (default: above the default minimum of 2) (set directly: deliveries arrive with E2/E3). */
  const qualify = async (orderId: string, delivered = THREE) => {
    const order = await ctx.prisma.order.update({ where: { id: orderId }, data: { riskLevel: 'low', confirmationStatus: 'awaiting', holdReason: null } });
    await ctx.prisma.customerRiskProfile.upsert({ where: { customerId: order.customerId }, update: { deliveredOrders: delivered }, create: { customerId: order.customerId, deliveredOrders: delivered } });
  };

  const orderOf = (orderId: string) => ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  const historyOf = (orderId: string) => ctx.prisma.orderStatusHistory.findMany({ where: { orderId, field: 'status' }, orderBy: { id: 'asc' } });

  describe('auto-confirmation', () => {
    it('disabled by default: a qualifying order stays awaiting confirmation, no message is queued', async () => {
      const order = await place();
      await qualify(order.orderId);

      expect(await policy.evaluate(order.orderId)).toEqual({ confirmed: false, reasons: ['disabled'] });
      expect((await orderOf(order.orderId)).status).toBe('awaiting_confirmation');
      expect(await ctx.prisma.outboxMessage.count({ where: { topic: 'auto_confirmation.evaluate' } })).toBe(0);
    });

    it('qualifying order auto-confirms when enabled (T2, system, auto_policy, reasons in history)', async () => {
      await setSettings('auto_confirmation', { enabled: true });
      const order = await place();
      await qualify(order.orderId, THREE);

      const result = await policy.evaluate(order.orderId);
      expect(result.confirmed).toBe(true);
      const row = await orderOf(order.orderId);
      expect(row.status).toBe('confirmed');
      expect(row.confirmationMethod).toBe('auto_policy');
      const last = (await historyOf(order.orderId)).at(-1);
      expect(last).toMatchObject({ toValue: 'confirmed', source: 'system' });
      expect(last?.metadata).toMatchObject({ rule: 'T2', autoConfirmation: { riskLevel: 'low', deliveredOrders: THREE, total: row.total.toFixed(MONEY_DECIMALS) } });
    });

    it('order creation queues the evaluation when enabled; the outbox worker runs it', async () => {
      await setSettings('auto_confirmation', { enabled: true, minDeliveredOrders: 0 });
      const order = await place();
      await qualify(order.orderId, 0);

      expect(await ctx.prisma.outboxMessage.count({ where: { topic: 'auto_confirmation.evaluate', aggregateId: order.orderId } })).toBe(1);
      await ctx.app.get(OutboxWorker).runDue(new Date(Date.now() + ONE_SECOND_MS));
      expect((await orderOf(order.orderId)).status).toBe('confirmed');
    });

    it('hold blocks auto-confirm (manual review, watchlist block_cod)', async () => {
      await setSettings('auto_confirmation', { enabled: true });
      const held = await place();
      await qualify(held.orderId);
      await ctx.prisma.order.update({ where: { id: held.orderId }, data: { confirmationStatus: 'manual_review', holdReason: 'risk_high' } });

      expect(await policy.evaluate(held.orderId)).toEqual({ confirmed: false, reasons: ['held_for_review'] });
      expect((await orderOf(held.orderId)).status).toBe('awaiting_confirmation');

      const watched = await place();
      await qualify(watched.orderId);
      const { shippingPhoneE164 } = await orderOf(watched.orderId);
      await ctx.prisma.watchlistEntry.create({ data: { phoneE164: shippingPhoneE164, severity: 'block_cod', reason: 'test', expiresAt: new Date(Date.now() + ONE_HOUR_MS) } });
      expect((await policy.evaluate(watched.orderId)).confirmed).toBe(false);
      expect((await orderOf(watched.orderId)).status).toBe('awaiting_confirmation');
    });

    it('never cancels: failing conditions leave the order as it was, with every reason', async () => {
      await setSettings('auto_confirmation', { enabled: true, maxTotal: '100.00', minDeliveredOrders: THREE, requirePhoneVerified: true });
      const order = await place();
      await ctx.prisma.order.update({ where: { id: order.orderId }, data: { riskLevel: 'high', holdReason: null, confirmationStatus: 'awaiting' } });
      const before = await orderOf(order.orderId);

      const result = await policy.evaluate(order.orderId);
      expect(result).toEqual({ confirmed: false, reasons: ['risk_too_high', 'total_too_high', 'not_enough_delivered_orders', 'phone_not_verified'] });
      const after = await orderOf(order.orderId);
      expect(after.status).toBe('awaiting_confirmation');
      expect(after.version).toBe(before.version);
    });

    it('a verified phone re-runs the policy when it requires one', async () => {
      await setSettings('auto_confirmation', { enabled: true, requirePhoneVerified: true });
      await setSettings('phone_verification', { mode: 'optional' });
      vi.spyOn(ctx.app.get(MessageChannels), 'firstReady').mockResolvedValue('sms');
      const order = await place();
      await qualify(order.orderId);
      await ctx.app.get(OutboxWorker).runDue(new Date(Date.now() + ONE_SECOND_MS));
      expect((await orderOf(order.orderId)).status).toBe('awaiting_confirmation');

      const http = request(ctx.app.getHttpServer());
      await http.post(`/api/order-access/${order.orderNumber}/phone-code`).set(ORDER_TOKEN_HEADER, order.accessToken).expect(HttpStatus.ACCEPTED);
      const code = SENT_CODE.exec(sent.at(-1)?.body ?? '')?.[0] ?? '';
      await request(ctx.app.getHttpServer()).post(`/api/order-access/${order.orderNumber}/phone-code/verify`).set(ORDER_TOKEN_HEADER, order.accessToken).send({ code }).expect(HttpStatus.OK);

      await ctx.app.get(OutboxWorker).runDue(new Date(Date.now() + ONE_SECOND_MS));
      const row = await orderOf(order.orderId);
      expect(row.status).toBe('confirmed');
      expect(row.confirmationMethod).toBe('auto_policy');
    });
  });

  describe('expiry', () => {
    const age = (orderId: string, ms: number) => ctx.prisma.order.update({ where: { id: orderId }, data: { createdAt: new Date(Date.now() - ms) } });

    it('expiry uses setting (set to 1h in test): older orders cancelled as unreachable, newer kept', async () => {
      await setSettings('confirmation', { expiryHours: 1 });
      const old = await place();
      const fresh = await place();
      await age(old.orderId, TWO_HOURS_MS);

      expect(await expiry.run(new Date())).toEqual({ expired: 1, skipped: 0 });
      const cancelled = await orderOf(old.orderId);
      expect(cancelled.status).toBe('cancelled');
      expect((await historyOf(old.orderId)).at(-1)).toMatchObject({ source: 'system', reasonCode: 'unreachable' });
      expect((await orderOf(fresh.orderId)).status).toBe('awaiting_confirmation');
    });

    it('default 72 h: a 2-hour-old order is kept', async () => {
      const order = await place();
      await age(order.orderId, TWO_HOURS_MS);

      expect(await expiry.run(new Date())).toEqual({ expired: 0, skipped: 0 });
    });

    it('held orders expire too', async () => {
      await setSettings('confirmation', { expiryHours: 1 });
      const order = await place();
      await ctx.prisma.order.update({ where: { id: order.orderId }, data: { confirmationStatus: 'manual_review', holdReason: 'risk_high' } });
      await age(order.orderId, TWO_HOURS_MS);

      await expiry.run(new Date());
      expect((await orderOf(order.orderId)).status).toBe('cancelled');
    });

    it('confirmed order older than expiry is never cancelled', async () => {
      await setSettings('confirmation', { expiryHours: 1 });
      const order = await place();
      await ctx.app.get(OrderTransitionService).apply({ orderId: order.orderId, action: 'confirm', actor: { type: 'system' } });
      await age(order.orderId, TWO_HOURS_MS);

      expect(await expiry.run(new Date())).toEqual({ expired: 0, skipped: 0 });
      expect((await orderOf(order.orderId)).status).toBe('confirmed');
    });

    it('order confirmed between query and transition is not cancelled (compare-and-set)', async () => {
      await setSettings('confirmation', { expiryHours: 1 });
      const order = await place();
      await age(order.orderId, TWO_HOURS_MS);
      // The candidate query sees the order awaiting; staff confirm it right after, before the expiry transaction locks it.
      const findMany = ctx.prisma.order.findMany.bind(ctx.prisma.order);
      vi.spyOn(ctx.prisma.order, 'findMany').mockImplementationOnce((async (...args: Parameters<typeof findMany>) => {
        const rows = await findMany(...args);
        await ctx.app.get(OrderTransitionService).apply({ orderId: order.orderId, action: 'confirm', actor: { type: 'system' } });
        return rows;
      }) as never);

      expect(await expiry.run(new Date())).toEqual({ expired: 0, skipped: 1 });
      expect((await orderOf(order.orderId)).status).toBe('confirmed');
    });

    it('future callback not expired; a past callback is', async () => {
      await setSettings('confirmation', { expiryHours: 1 });
      const later = await place();
      const missed = await place();
      await age(later.orderId, TWO_HOURS_MS);
      await age(missed.orderId, TWO_HOURS_MS);
      await ctx.prisma.order.update({ where: { id: later.orderId }, data: { confirmationStatus: 'callback', callbackAt: new Date(Date.now() + ONE_HOUR_MS) } });
      await ctx.prisma.order.update({ where: { id: missed.orderId }, data: { confirmationStatus: 'callback', callbackAt: new Date(Date.now() - ONE_HOUR_MS) } });

      expect(await expiry.run(new Date())).toEqual({ expired: 1, skipped: 0 });
      expect((await orderOf(later.orderId)).status).toBe('awaiting_confirmation');
      expect((await orderOf(missed.orderId)).status).toBe('cancelled');
    });
  });
});
