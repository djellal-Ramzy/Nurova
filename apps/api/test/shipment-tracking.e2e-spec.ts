import { HttpStatus } from '@nestjs/common';
import type { NormalizedShipmentStatus } from '@nuvora/contracts';
import request from 'supertest';
import { IntegrationCredentialService } from '../src/modules/integrations/integration-credential.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext } from '../src/modules/orders/order-creation.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { OutboxWorker } from '../src/modules/outbox/outbox-worker.service.js';
import { ShipmentTrackingPoller } from '../src/modules/shipments/shipment-tracking-poller.service.js';
import { BaseProviderAdapter, MINIMAL_CAPABILITIES, NO_OPERATIONS } from '../src/modules/shipping/core/base-provider-adapter.js';
import type { AdapterDefinition, ProviderCapabilities, ProviderContext, ProviderResult, RawWebhookRequest, WebhookOutcome } from '../src/modules/shipping/core/provider-adapter.js';
import { ProviderRegistry } from '../src/modules/shipping/core/provider-registry.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';
import { MOCK_SIGNATURE_HEADER, MockFullProvider, MockMinimalProvider, signMockWebhook } from './support/mock-providers.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 84;
const COMMUNE_ID = 8401;
const STOCK = 10;
const ONE_SECOND_MS = 1000;
const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 3_600_000;
const TWO_HOURS_MS = 7_200_000;
const FULL_POLL_MS = 900_000;
const REPLAY_WINDOW_SECONDS = 300;
const PHONE_SUFFIX_DIGITS = 4;
const TWO_POLLS = 2;
const REFUSED_CALLS = 3;
/** What our webhook URL ends with: the token, base64url, at least 40 characters. */
const TOKEN_PATH_SUFFIX = String.raw`/[A-Za-z0-9_-]{40,}$`;
const WEBHOOK_SECRET = 'whsec-test-1';
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.17', userAgent: 'test-agent' };

/** No signature of its own: our URL token protects it; it sends a timestamp (replay window). Invented for tests. */
class TokenWebhookProvider extends BaseProviderAdapter {
  readonly definition: AdapterDefinition = { family: 'mock-token', integrationMode: 'direct', credentialFields: [{ key: 'token', label: 'Token', secret: true, required: true }], adapterVersion: 'test', docs: null };

  getCapabilities(): ProviderCapabilities {
    return { ...MINIMAL_CAPABILITIES, operations: { ...NO_OPERATIONS, handleWebhook: true }, webhooks: { signature: 'none', replayWindowSeconds: REPLAY_WINDOW_SECONDS } };
  }

  override async handleWebhook(_ctx: ProviderContext, request: RawWebhookRequest): Promise<ProviderResult<WebhookOutcome>> {
    const body = JSON.parse(request.rawBody.toString('utf8')) as { id: string; tracking: string; status: string; at: string; sentAt: string };
    return {
      ok: true,
      value: {
        signatureValid: true,
        externalEventId: body.id,
        sentAt: new Date(body.sentAt),
        events: [{ trackingNumber: body.tracking, status: this.mapStatus(body.status), rawStatus: body.status, occurredAt: new Date(body.at), description: null, location: null, reasonCode: null }],
      },
    };
  }

  mapStatus(raw: string): NormalizedShipmentStatus | null {
    return raw === 'picked' ? 'handed_over' : null;
  }
}

type Connection = { id: string; providerId: string };

/** Carrier tracking through webhooks and polling (task E3, test carriers). */
describe('Shipment tracking (e2e)', () => {
  let ctx: TestContext;
  let full: MockFullProvider;
  let minimal: MockMinimalProvider;
  let variantId: string;
  let owner: string;
  let fullConnection: Connection;
  let minimalConnection: Connection;
  let tokenConnection: Connection;
  let phoneSequence = 0;
  let trackingSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    full = new MockFullProvider();
    minimal = new MockMinimalProvider();
    const registry = ctx.app.get(ProviderRegistry);
    [full, minimal, new TokenWebhookProvider()].forEach((adapter) => registry.register(adapter));
  });

  const connect = async (code: string, secrets: Record<string, string>): Promise<Connection> => {
    const provider = await ctx.prisma.deliveryProvider.upsert({ where: { code }, update: { isSupported: true, apiFamily: code }, create: { code, name: `Carrier ${code}`, apiFamily: code, isSupported: true } });
    const credential = await ctx.app.get(IntegrationCredentialService).save({ provider: code, label: 'API', secrets });
    const connection = await ctx.prisma.deliveryProviderAccount.create({ data: { providerId: provider.id, label: 'API', connectionMode: 'api', credentialId: credential.id, status: 'connected', isDefault: code === 'mock-full' } });
    return { id: connection.id, providerId: provider.id };
  };

  beforeEach(async () => {
    full.created.clear();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.adminNotification.deleteMany();
    await ctx.prisma.webhookEvent.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test suivi', nameAr: 'تتبع' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Suivi centre', nameAr: 'مركز' } });
    fullConnection = await connect('mock-full', { apiToken: 'valid-token', webhookSecret: WEBHOOK_SECRET });
    minimalConnection = await connect('mock-minimal', { apiKey: 'k' });
    tokenConnection = await connect('mock-token', { token: 't' });
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId: fullConnection.providerId, accountId: fullConnection.id, wilayaId: WILAYA_ID, communeId: null, externalCode: 'W84', status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId: fullConnection.providerId, accountId: fullConnection.id, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '400.00', source: 'manual' } });
    const product = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'tracking-shirt' } },
        variants: { create: { sku: 'SKU-track', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
    owner = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'owner', email: 'tracking@nuvora.test' })));
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.adminNotification.deleteMany();
    await ctx.prisma.webhookEvent.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.deliveryProvider.deleteMany({ where: { code: { in: ['mock-full', 'mock-minimal', 'mock-token'] } } });
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  /** An order ready to ship with a shipment the carrier registered (as after E1), due for polling now. */
  const shippedWith = async (connection: Connection): Promise<{ orderId: string; shipmentId: string; tracking: string }> => {
    phoneSequence += 1;
    trackingSequence += 1;
    const placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 47 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 600 logements, bloc F' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    const orderId = placed.orderId;
    await ctx.prisma.order.update({ where: { id: orderId }, data: { shippingAccountId: connection.id, shippingProviderId: connection.providerId } });
    const transitions = ctx.app.get(OrderTransitionService);
    await transitions.apply({ orderId, action: 'confirm', actor: { type: 'system' } });
    const tracking = `TRK-${trackingSequence}`;
    const shipment = await ctx.prisma.shipment.create({
      data: { orderId, providerId: connection.providerId, accountId: connection.id, status: 'created', createdVia: 'api', trackingNumber: tracking, deliveryMode: 'home', idempotencyKey: `shipment:${orderId}:1`, nextPollAt: new Date() },
    });
    await transitions.apply({ orderId, action: 'mark_ready_to_ship', actor: { type: 'system' } });
    return { orderId, shipmentId: shipment.id, tracking };
  };

  const signed = (connectionId: string, body: object, secret = WEBHOOK_SECRET) => {
    const raw = Buffer.from(JSON.stringify(body));
    return http().post(`/api/webhooks/shipping/${connectionId}`).set('Content-Type', 'application/json').set(MOCK_SIGNATURE_HEADER, signMockWebhook(secret, raw)).send(raw.toString('utf8'));
  };
  const runOutbox = () => ctx.app.get(OutboxWorker).runDue(new Date(Date.now() + ONE_SECOND_MS));
  const poll = (at = new Date()) => ctx.app.get(ShipmentTrackingPoller).runDue(at);
  const orderStatus = async (orderId: string) => (await ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } })).status;
  const shipmentOf = (id: string) => ctx.prisma.shipment.findUniqueOrThrow({ where: { id } });
  const stock = async () => (await ctx.app.get(InventoryService).levels([variantId])).get(variantId);
  const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

  it('valid HMAC processed: stored, then applied asynchronously (T8, stock committed)', async () => {
    const { orderId, shipmentId, tracking } = await shippedWith(fullConnection);

    const response = await signed(fullConnection.id, { id: 'evt-1', tracking, status: 'picked', at: at(-ONE_MINUTE_MS) }).expect(HttpStatus.OK);
    expect(response.body).toEqual({ received: true });
    const stored = await ctx.prisma.webhookEvent.findFirstOrThrow({ where: { externalId: 'evt-1' } });
    expect(stored).toMatchObject({ source: 'mock-full', accountId: fullConnection.id, signatureOk: true, status: 'received' });
    expect(await orderStatus(orderId)).toBe('ready_to_ship');

    await runOutbox();
    expect((await ctx.prisma.webhookEvent.findUniqueOrThrow({ where: { id: stored.id } })).status).toBe('processed');
    expect(await shipmentOf(shipmentId)).toMatchObject({ status: 'handed_over', rawStatus: 'picked' });
    expect(await orderStatus(orderId)).toBe('shipped');
    expect(await stock()).toMatchObject({ onHand: STOCK - 1, reserved: 0 });
    expect(await ctx.prisma.shipmentEvent.count({ where: { shipmentId, source: 'webhook', status: 'handed_over' } })).toBe(1);
  });

  it('invalid signature: stored, not processed, staff alerted', async () => {
    const { orderId, shipmentId, tracking } = await shippedWith(fullConnection);

    const refused = await signed(fullConnection.id, { id: 'evt-forged', tracking, status: 'done', at: at(0) }, 'wrong-secret').expect(HttpStatus.UNAUTHORIZED);
    expect(refused.body.code).toBe('invalid_signature');
    const stored = await ctx.prisma.webhookEvent.findFirstOrThrow({ where: { accountId: fullConnection.id } });
    expect(stored).toMatchObject({ signatureOk: false, status: 'ignored', error: 'invalid_signature', externalId: null });
    expect(await ctx.prisma.outboxMessage.count({ where: { topic: 'shipping.webhook.process' } })).toBe(0);

    await runOutbox();
    expect((await shipmentOf(shipmentId)).status).toBe('created');
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
    expect(await ctx.prisma.adminNotification.count({ where: { type: 'delivery_api_failure', entityId: fullConnection.id } })).toBe(1);
    // A burst of forged calls raises one alert, not one per call.
    await signed(fullConnection.id, { id: 'evt-forged-2', tracking, status: 'done', at: at(0) }, 'wrong-secret').expect(HttpStatus.UNAUTHORIZED);
    expect(await ctx.prisma.adminNotification.count({ where: { type: 'delivery_api_failure', entityId: fullConnection.id } })).toBe(1);
  });

  it('duplicate ignored: same provider event id stored and processed once', async () => {
    const { shipmentId, tracking } = await shippedWith(fullConnection);
    const body = { id: 'evt-dup', tracking, status: 'picked', at: at(-ONE_MINUTE_MS) };

    await signed(fullConnection.id, body).expect(HttpStatus.OK);
    await signed(fullConnection.id, body).expect(HttpStatus.OK);
    expect(await ctx.prisma.webhookEvent.count({ where: { externalId: 'evt-dup' } })).toBe(1);
    expect(await ctx.prisma.outboxMessage.count({ where: { topic: 'shipping.webhook.process' } })).toBe(1);
    await runOutbox();
    expect(await ctx.prisma.shipmentEvent.count({ where: { shipmentId } })).toBe(1);
  });

  it('out-of-order: delivered while ready_to_ship commits stock once; late and repeated events change nothing', async () => {
    const { orderId, shipmentId, tracking } = await shippedWith(fullConnection);
    const deliveredAt = at(-ONE_HOUR_MS);

    await signed(fullConnection.id, { id: 'evt-done', tracking, status: 'done', at: deliveredAt }).expect(HttpStatus.OK);
    await runOutbox();
    expect(await orderStatus(orderId)).toBe('delivered');
    expect(await stock()).toMatchObject({ onHand: STOCK - 1, reserved: 0 });

    // Earlier "moving" arriving late, and the same delivery under another id.
    await signed(fullConnection.id, { id: 'evt-late', tracking, status: 'moving', at: at(-TWO_HOURS_MS) }).expect(HttpStatus.OK);
    await signed(fullConnection.id, { id: 'evt-done-again', tracking, status: 'done', at: deliveredAt }).expect(HttpStatus.OK);
    await runOutbox();
    expect(await shipmentOf(shipmentId)).toMatchObject({ status: 'delivered', nextPollAt: null });
    expect(await orderStatus(orderId)).toBe('delivered');
    expect(await stock()).toMatchObject({ onHand: STOCK - 1, reserved: 0 });
    expect(await ctx.prisma.shipmentEvent.findMany({ where: { shipmentId }, orderBy: { occurredAt: 'asc' }, select: { status: true } })).toEqual([{ status: 'in_transit' }, { status: 'delivered' }]);
  });

  it('unknown carrier status: kept raw, nothing moves, staff alerted', async () => {
    const { orderId, shipmentId, tracking } = await shippedWith(fullConnection);

    await signed(fullConnection.id, { id: 'evt-odd', tracking, status: 'teleported', at: at(0) }).expect(HttpStatus.OK);
    await runOutbox();
    expect((await shipmentOf(shipmentId)).status).toBe('created');
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
    expect((await ctx.prisma.webhookEvent.findFirstOrThrow({ where: { externalId: 'evt-odd' } })).payload).toMatchObject({ events: [expect.objectContaining({ rawStatus: 'teleported', status: null })] });
    const alert = await ctx.prisma.adminNotification.findFirstOrThrow({ where: { type: 'delivery_api_failure', entityId: fullConnection.id } });
    expect(alert.body).toContain('teleported');
  });

  it('minimal mock polled, never webhooked', async () => {
    const { orderId, shipmentId, tracking } = await shippedWith(minimalConnection);

    const refused = await http().post(`/api/webhooks/shipping/${minimalConnection.id}`).set('Content-Type', 'application/json').send({ tracking, status: 'done' }).expect(HttpStatus.NOT_FOUND);
    expect(refused.body.code).toBe('webhooks_unsupported');
    expect(await ctx.prisma.webhookEvent.count()).toBe(0);

    const tracked = vi.spyOn(minimal, 'trackShipment');
    expect(await poll()).toMatchObject({ polled: 1 });
    expect(tracked).toHaveBeenCalledWith(expect.anything(), [{ externalId: null, trackingNumber: tracking }]);
    expect(await shipmentOf(shipmentId)).toMatchObject({ status: 'delivered', nextPollAt: null });
    expect(await orderStatus(orderId)).toBe('delivered');
    expect(await stock()).toMatchObject({ onHand: STOCK - 1, reserved: 0 });
    expect(await ctx.prisma.shipmentEvent.count({ where: { shipmentId, source: 'poll' } })).toBe(1);

    expect(await poll()).toMatchObject({ polled: 0 });
    expect(tracked).toHaveBeenCalledTimes(1);
    tracked.mockRestore();
  });

  it('polling respects the provider interval (next_poll_at)', async () => {
    const { shipmentId } = await shippedWith(fullConnection);
    const tracked = vi.spyOn(full, 'trackShipment');
    const now = new Date();

    await poll(now);
    const after = await shipmentOf(shipmentId);
    expect(after.status).toBe('in_transit');
    expect(after.nextPollAt?.getTime()).toBe(now.getTime() + FULL_POLL_MS);
    await poll(new Date(now.getTime() + ONE_MINUTE_MS));
    expect(tracked).toHaveBeenCalledTimes(1);
    await poll(new Date(now.getTime() + FULL_POLL_MS + ONE_SECOND_MS));
    expect(tracked).toHaveBeenCalledTimes(TWO_POLLS);
    tracked.mockRestore();
  });

  it('disconnected connection: webhook refused, not polled, history kept', async () => {
    const { shipmentId, tracking } = await shippedWith(fullConnection);
    await signed(fullConnection.id, { id: 'evt-before', tracking, status: 'picked', at: at(-ONE_MINUTE_MS) }).expect(HttpStatus.OK);
    await runOutbox();

    await http().post(`/api/shipping/connections/${fullConnection.id}/disconnect`).set('Authorization', owner).expect(HttpStatus.OK);
    const refused = await signed(fullConnection.id, { id: 'evt-after', tracking, status: 'done', at: at(0) }).expect(HttpStatus.GONE);
    expect(refused.body.code).toBe('connection_unavailable');
    const tracked = vi.spyOn(full, 'trackShipment');
    expect(await poll(new Date(Date.now() + TWO_HOURS_MS))).toMatchObject({ polled: 0 });
    expect(tracked).not.toHaveBeenCalled();
    tracked.mockRestore();

    expect(await ctx.prisma.webhookEvent.count({ where: { accountId: fullConnection.id } })).toBe(1);
    expect(await ctx.prisma.shipmentEvent.count({ where: { shipmentId } })).toBe(1);
    expect((await shipmentOf(shipmentId)).status).toBe('handed_over');
  });

  it('URL token for providers without signatures; replay window enforced', async () => {
    const { shipmentId, tracking } = await shippedWith(tokenConnection);
    const issued = await http().post(`/api/shipping/connections/${tokenConnection.id}/webhook-token`).set('Authorization', owner).expect(HttpStatus.OK);
    const path = (issued.body as { path: string }).path;
    // Accepts "/api/webhooks/shipping/abc/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"; rejects "/api/webhooks/shipping/abc/short".
    // https://regex101.com/?flavor=javascript&regex=%5E%2Fapi%2Fwebhooks%2Fshipping%2Fabc%2F%5BA-Za-z0-9_-%5D%7B40%2C%7D%24&testString=%2Fapi%2Fwebhooks%2Fshipping%2Fabc%2FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde
    expect(path).toMatch(new RegExp(`^/api/webhooks/shipping/${tokenConnection.id}${TOKEN_PATH_SUFFIX}`));
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipping.webhook_token_issued', entityId: tokenConnection.id } })).toBe(1);
    const body = (id: string, sentAt: string) => ({ id, tracking, status: 'picked', at: at(-ONE_MINUTE_MS), sentAt });

    const noToken = await http().post(`/api/webhooks/shipping/${tokenConnection.id}`).set('Content-Type', 'application/json').send(body('evt-a', at(0))).expect(HttpStatus.UNAUTHORIZED);
    expect(noToken.body.code).toBe('invalid_token');
    await http().post(`/api/webhooks/shipping/${tokenConnection.id}/not-the-token`).set('Content-Type', 'application/json').send(body('evt-b', at(0))).expect(HttpStatus.UNAUTHORIZED);
    const stale = await http().post(path).set('Content-Type', 'application/json').send(body('evt-c', at(-TWO_HOURS_MS))).expect(HttpStatus.UNAUTHORIZED);
    expect(stale.body.code).toBe('outside_replay_window');

    await http().post(path).set('Content-Type', 'application/json').send(body('evt-d', at(0))).expect(HttpStatus.OK);
    await runOutbox();
    expect((await shipmentOf(shipmentId)).status).toBe('handed_over');
    expect(await ctx.prisma.webhookEvent.count({ where: { accountId: tokenConnection.id, signatureOk: false } })).toBe(REFUSED_CALLS);
  });
});
