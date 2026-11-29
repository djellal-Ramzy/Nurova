import { HttpStatus } from '@nestjs/common';
import type { NormalizedShipmentStatus, ShipmentView } from '@nuvora/contracts';
import request from 'supertest';
import { IntegrationCredentialService } from '../src/modules/integrations/integration-credential.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext } from '../src/modules/orders/order-creation.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { OutboxWorker } from '../src/modules/outbox/outbox-worker.service.js';
import { BaseProviderAdapter, MINIMAL_CAPABILITIES, NO_OPERATIONS } from '../src/modules/shipping/core/base-provider-adapter.js';
import type { AdapterDefinition, CreatedShipment, CreateShipmentRequest, ProviderCapabilities, ProviderResult, ShippingLabel } from '../src/modules/shipping/core/provider-adapter.js';
import { ProviderRegistry } from '../src/modules/shipping/core/provider-registry.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 83;
const COMMUNE_ID = 8301;
const STOCK = 10;
const ONE_SECOND_MS = 1000;
const TWO_HOURS_MS = 7_200_000;
const PHONE_SUFFIX_DIGITS = 4;
const TWO = 2;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.15', userAgent: 'test-agent' };

type CreateScript = { kind: 'ok' } | { kind: 'error'; error: Extract<ProviderResult<never>, { ok: false }>['error'] } | { kind: 'throw' } | { kind: 'created_then_throw' };

/** A test carrier whose next answers each test chooses. Statuses and fields are invented for tests. */
class ScriptedProvider extends BaseProviderAdapter {
  readonly definition: AdapterDefinition;
  readonly created = new Map<string, CreatedShipment>();
  readonly references: string[] = [];
  script: CreateScript[] = [];
  cancelResult: ProviderResult<void> = { ok: true, value: undefined };
  cancelCalls = 0;

  constructor(
    family: string,
    private readonly full: boolean,
  ) {
    super();
    this.definition = { family, integrationMode: 'direct', credentialFields: [{ key: 'token', label: 'Token', secret: true, required: true }], adapterVersion: 'test', docs: null };
  }

  getCapabilities(): ProviderCapabilities {
    return {
      ...MINIMAL_CAPABILITIES,
      operations: { ...NO_OPERATIONS, createShipment: true, cancelShipment: this.full, getShippingLabel: this.full },
      createShipment: { idempotentByReference: this.full, lookupByReference: this.full, twoPhase: false },
      cancel: this.full ? { allowedUntil: 'created' } : null,
      labels: this.full ? { formats: ['pdf_url'] } : null,
    };
  }

  override async createShipment(_ctx: unknown, request: CreateShipmentRequest): Promise<ProviderResult<CreatedShipment>> {
    this.references.push(request.reference);
    const next = this.script.shift() ?? { kind: 'ok' };
    if (next.kind === 'error') return { ok: false, error: next.error };
    if (next.kind === 'throw') throw new Error('socket hang up');
    const shipment = this.created.get(request.reference) ?? { externalId: `ext-${this.created.size + 1}`, trackingNumber: `TRK-${this.created.size + 1}`, labelUrl: null, carrierCost: '400.00' };
    this.created.set(request.reference, shipment);
    if (next.kind === 'created_then_throw') throw new Error('timeout after the provider registered it');
    return { ok: true, value: shipment };
  }

  override async findShipmentByReference(_ctx: unknown, reference: string): Promise<ProviderResult<CreatedShipment | null>> {
    return this.full ? { ok: true, value: this.created.get(reference) ?? null } : super.findShipmentByReference(_ctx as never, reference);
  }

  override async cancelShipment(): Promise<ProviderResult<void>> {
    this.cancelCalls += 1;
    return this.full ? this.cancelResult : super.cancelShipment(undefined as never, undefined as never);
  }

  override async getShippingLabel(_ctx: unknown, ref: { trackingNumber: string }): Promise<ProviderResult<ShippingLabel>> {
    return this.full ? { ok: true, value: { kind: 'pdf_url', url: `https://labels.test.example/${ref.trackingNumber}.pdf` } } : super.getShippingLabel(_ctx as never, ref as never);
  }

  mapStatus(): NormalizedShipmentStatus | null {
    return null;
  }

  reset(): void {
    this.created.clear();
    this.references.length = 0;
    this.script = [];
    this.cancelResult = { ok: true, value: undefined };
    this.cancelCalls = 0;
  }
}

/** Shipment creation with safe retries, unknown outcomes, labels and cancellation (task E1, test carriers). */
describe('Shipments (e2e)', () => {
  let ctx: TestContext;
  let full: ScriptedProvider;
  let minimal: ScriptedProvider;
  let variantId: string;
  let manager: string;
  let fullConnection: { id: string; providerId: string };
  let minimalConnection: { id: string; providerId: string };
  let manualConnectionId: string;
  let phoneSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    full = new ScriptedProvider('mock-ship-full', true);
    minimal = new ScriptedProvider('mock-ship-minimal', false);
    ctx.app.get(ProviderRegistry).register(full);
    ctx.app.get(ProviderRegistry).register(minimal);
  });

  const connect = async (code: string, family: string, isDefault: boolean): Promise<{ id: string; providerId: string }> => {
    const provider = await ctx.prisma.deliveryProvider.upsert({ where: { code }, update: { isSupported: true, apiFamily: family }, create: { code, name: `Carrier ${code}`, apiFamily: family, isSupported: true } });
    const credential = await ctx.app.get(IntegrationCredentialService).save({ provider: code, label: 'API', secrets: { token: 't' } });
    const connection = await ctx.prisma.deliveryProviderAccount.create({ data: { providerId: provider.id, label: 'API', connectionMode: 'api', credentialId: credential.id, status: 'connected', isDefault } });
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId: provider.id, accountId: connection.id, wilayaId: WILAYA_ID, communeId: null, externalCode: 'W83', status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId: provider.id, accountId: connection.id, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '400.00', source: 'manual' } });
    return { id: connection.id, providerId: provider.id };
  };

  beforeEach(async () => {
    full.reset();
    minimal.reset();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.adminNotification.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test expéditions', nameAr: 'شحن' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Expéditions centre', nameAr: 'مركز' } });
    fullConnection = await connect('mock-ship-full', 'mock-ship-full', true);
    minimalConnection = await connect('mock-ship-minimal', 'mock-ship-minimal', false);
    const yalidine = await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } });
    manualConnectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId: yalidine.id, label: 'Manual', connectionMode: 'manual', status: 'connected' } })).id;
    const product = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'ship-shirt' } },
        variants: { create: { sku: 'SKU-ship', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'ship@nuvora.test' })));
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.adminNotification.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.deliveryProvider.deleteMany({ where: { code: { in: ['mock-ship-full', 'mock-ship-minimal'] } } });
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  /** A confirmed order on the given connection. */
  const confirmedOrder = async (connection = fullConnection): Promise<string> => {
    phoneSequence += 1;
    const placed = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 44 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 400 logements, bloc D' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    if (connection.id !== fullConnection.id) await ctx.prisma.order.update({ where: { id: placed.orderId }, data: { shippingAccountId: connection.id, shippingProviderId: connection.providerId } });
    await ctx.app.get(OrderTransitionService).apply({ orderId: placed.orderId, action: 'confirm', actor: { type: 'system' } });
    return placed.orderId;
  };

  const requestShipment = (orderId: string) => http().post(`/api/orders/${orderId}/shipments`).set('Authorization', manager);
  const runOutbox = (at = Date.now() + ONE_SECOND_MS) => ctx.app.get(OutboxWorker).runDue(new Date(at));
  const shipmentOf = (id: string) => ctx.prisma.shipment.findUniqueOrThrow({ where: { id } });
  const orderStatus = async (orderId: string) => (await ctx.prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } })).status;
  const stock = async () => (await ctx.app.get(InventoryService).levels([variantId])).get(variantId);

  it('success → created + T5, reservation kept, nothing committed', async () => {
    const orderId = await confirmedOrder();
    const pending = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;
    expect(pending).toMatchObject({ status: 'pending_creation', attempt: 1 });
    expect(full.references).toEqual([]);

    await runOutbox();
    const shipment = await shipmentOf(pending.id);
    expect(shipment).toMatchObject({ status: 'created', trackingNumber: 'TRK-1', externalId: 'ext-1', attemptCount: 1 });
    expect(full.references).toEqual([`shipment:${orderId}:1`]);
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
    expect(await stock()).toMatchObject({ onHand: STOCK, reserved: 1 });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipment.requested', entityId: pending.id } })).toBe(1);
  });

  it('validation error → creation_failed, order/reservations/stock unchanged, staff alerted', async () => {
    const orderId = await confirmedOrder();
    full.script = [{ kind: 'error', error: { kind: 'validation', message: 'Address too short', fields: { address: 'too short' } } }];
    const pending = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;

    await runOutbox();
    expect(await shipmentOf(pending.id)).toMatchObject({ status: 'creation_failed', lastError: 'Address too short' });
    expect(await orderStatus(orderId)).toBe('confirmed');
    expect(await stock()).toMatchObject({ onHand: STOCK, reserved: 1 });
    expect(await ctx.prisma.adminNotification.count({ where: { type: 'delivery_api_failure', entityId: pending.id } })).toBe(1);
  });

  it('timeout → creation_unknown, no automatic retry (provider without lookup)', async () => {
    const orderId = await confirmedOrder(minimalConnection);
    minimal.script = [{ kind: 'throw' }];
    const pending = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;

    await runOutbox();
    expect((await shipmentOf(pending.id)).status).toBe('creation_unknown');
    await runOutbox(Date.now() + TWO_HOURS_MS);
    expect(minimal.references).toHaveLength(1);
    expect(await orderStatus(orderId)).toBe('confirmed');
    // A new attempt is refused while the outcome is unknown: the first one may exist at the carrier.
    expect((await requestShipment(orderId).expect(HttpStatus.CONFLICT)).body.code).toBe('live_shipment');
  });

  it('mock with lookup resolves unknown without duplicate', async () => {
    const orderId = await confirmedOrder();
    full.script = [{ kind: 'created_then_throw' }];
    const pending = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;

    await runOutbox();
    expect(await shipmentOf(pending.id)).toMatchObject({ status: 'created', trackingNumber: 'TRK-1' });
    expect(full.references).toHaveLength(1);
    expect(full.created.size).toBe(1);
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
  });

  it('staff reconcile an unknown outcome: found at the carrier → created + T5, audited', async () => {
    const orderId = await confirmedOrder(minimalConnection);
    minimal.script = [{ kind: 'throw' }];
    const pending = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;
    await runOutbox();

    const lookup = await http().post(`/api/shipments/${pending.id}/reconcile`).set('Authorization', manager).send({ action: 'lookup' }).expect(HttpStatus.CONFLICT);
    expect(lookup.body.code).toBe('unsupported');
    await http().post(`/api/shipments/${pending.id}/reconcile`).set('Authorization', manager).send({ action: 'found' }).expect(HttpStatus.BAD_REQUEST);
    const found = (await http().post(`/api/shipments/${pending.id}/reconcile`).set('Authorization', manager).send({ action: 'found', trackingNumber: 'ZX-998' }).expect(HttpStatus.OK)).body as ShipmentView;
    expect(found).toMatchObject({ status: 'created', trackingNumber: 'ZX-998' });
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipment.reconciled', entityId: pending.id } })).toBe(1);
  });

  it('retry after failure → attempt 2, never two live shipments', async () => {
    const orderId = await confirmedOrder();
    full.script = [{ kind: 'error', error: { kind: 'rejected', message: 'Destination closed' } }];
    const first = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;
    await runOutbox();
    expect((await shipmentOf(first.id)).status).toBe('creation_failed');

    const second = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;
    expect(second.attempt).toBe(TWO);
    const [again, concurrent] = await Promise.all([requestShipment(orderId), requestShipment(orderId)]);
    expect([again.status, concurrent.status]).toEqual([HttpStatus.CONFLICT, HttpStatus.CONFLICT]);

    await runOutbox();
    expect(full.references).toEqual([`shipment:${orderId}:1`, `shipment:${orderId}:2`]);
    const live = await ctx.prisma.shipment.count({ where: { orderId, status: { notIn: ['creation_failed', 'cancelled', 'returned_to_sender'] } } });
    expect(live).toBe(1);
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
  });

  it('temporary error → retried later with the same reference', async () => {
    const orderId = await confirmedOrder();
    full.script = [{ kind: 'error', error: { kind: 'temporary', message: 'Busy' } }];
    const pending = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;

    expect((await runOutbox()).retried).toBe(1);
    expect((await shipmentOf(pending.id)).status).toBe('pending_creation');
    await runOutbox(Date.now() + TWO_HOURS_MS);
    expect((await shipmentOf(pending.id)).status).toBe('created');
    expect(full.references).toEqual([`shipment:${orderId}:1`, `shipment:${orderId}:1`]);
  });

  it('label unsupported → clear 409 unsupported; supported → link', async () => {
    const minimalOrder = await confirmedOrder(minimalConnection);
    const minimalShipment = (await requestShipment(minimalOrder).expect(HttpStatus.CREATED)).body as ShipmentView;
    const fullOrder = await confirmedOrder();
    const fullShipment = (await requestShipment(fullOrder).expect(HttpStatus.CREATED)).body as ShipmentView;
    await runOutbox();

    const refused = await http().get(`/api/shipments/${minimalShipment.id}/label`).set('Authorization', manager).expect(HttpStatus.CONFLICT);
    expect(refused.body).toMatchObject({ code: 'unsupported', message: 'This provider does not offer labels' });
    const label = await http().get(`/api/shipments/${fullShipment.id}/label`).set('Authorization', manager).expect(HttpStatus.OK);
    expect(label.body).toEqual({ url: 'https://labels.test.example/TRK-1.pdf' });
  });

  it('cancel unsupported → refused, order unchanged', async () => {
    const orderId = await confirmedOrder(minimalConnection);
    const shipment = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;
    await runOutbox();

    const refused = await http().post(`/api/shipments/${shipment.id}/cancel`).set('Authorization', manager).send({ reasonCode: 'customer_request' }).expect(HttpStatus.CONFLICT);
    expect(refused.body.code).toBe('unsupported');
    expect((await shipmentOf(shipment.id)).status).toBe('created');
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
    expect(await stock()).toMatchObject({ reserved: 1 });
  });

  it('cancel refused by the provider → shipment and order unchanged', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;
    await runOutbox();
    full.cancelResult = { ok: false, error: { kind: 'rejected', message: 'Already picked up' } };

    const refused = await http().post(`/api/shipments/${shipment.id}/cancel`).set('Authorization', manager).send({ reasonCode: 'customer_request' }).expect(HttpStatus.CONFLICT);
    expect(refused.body).toMatchObject({ code: 'provider_refused', message: 'Already picked up' });
    expect((await shipmentOf(shipment.id)).status).toBe('created');
    expect(await orderStatus(orderId)).toBe('ready_to_ship');
  });

  it('cancel success releases stock (shipment cancelled, T7)', async () => {
    const orderId = await confirmedOrder();
    const shipment = (await requestShipment(orderId).expect(HttpStatus.CREATED)).body as ShipmentView;
    await runOutbox();
    expect(await stock()).toMatchObject({ reserved: 1 });

    const cancelled = (await http().post(`/api/shipments/${shipment.id}/cancel`).set('Authorization', manager).send({ reasonCode: 'customer_request' }).expect(HttpStatus.OK)).body as ShipmentView;
    expect(cancelled.status).toBe('cancelled');
    expect(full.cancelCalls).toBe(1);
    expect(await orderStatus(orderId)).toBe('cancelled');
    expect(await stock()).toMatchObject({ onHand: STOCK, reserved: 0 });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipment.cancelled', entityId: shipment.id } })).toBe(1);
  });

  it('refusals before any call: unconfirmed order, manual connection, unmapped wilaya, permission', async () => {
    phoneSequence += 1;
    const awaiting = await ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: 'Amina Benali', phone: `0555 45 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 400 logements, bloc D' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
    expect((await requestShipment(awaiting.orderId).expect(HttpStatus.CONFLICT)).body.code).toBe('order_not_shippable');

    const manual = await confirmedOrder();
    await ctx.prisma.order.update({ where: { id: manual }, data: { shippingAccountId: manualConnectionId } });
    expect((await requestShipment(manual).expect(HttpStatus.CONFLICT)).body.code).toBe('manual_connection');

    const unmapped = await confirmedOrder();
    await ctx.prisma.providerLocationMapping.deleteMany({ where: { accountId: fullConnection.id } });
    expect((await requestShipment(unmapped).expect(HttpStatus.CONFLICT)).body.code).toBe('destination_not_mapped');

    const marketing = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'marketing@nuvora.test' })));
    await http().post(`/api/orders/${unmapped}/shipments`).set('Authorization', marketing).expect(HttpStatus.FORBIDDEN);
    expect(await ctx.prisma.shipment.count()).toBe(0);
  });

  it('bulk: each order reported, a refusal does not stop the others', async () => {
    const ready = await confirmedOrder();
    const manual = await confirmedOrder();
    await ctx.prisma.order.update({ where: { id: manual }, data: { shippingAccountId: manualConnectionId } });

    const results = (await http().post('/api/shipments/bulk').set('Authorization', manager).send({ orderIds: [ready, manual] }).expect(HttpStatus.OK)).body as { orderId: string; ok: boolean; code?: string }[];
    expect(results).toEqual([expect.objectContaining({ orderId: ready, ok: true }), expect.objectContaining({ orderId: manual, ok: false, code: 'manual_connection' })]);
  });
});
