import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NormalizedShipmentStatus } from '@nuvora/contracts';
import { BaseProviderAdapter, MINIMAL_CAPABILITIES, NO_OPERATIONS } from '../../src/modules/shipping/core/base-provider-adapter.js';
import type {
  AdapterDefinition,
  ConnectionCheck,
  CreatedShipment,
  CreateShipmentRequest,
  NormalizedShipmentEvent,
  ProviderCapabilities,
  ProviderContext,
  ProviderLocations,
  ProviderRate,
  ProviderResult,
  RawWebhookRequest,
  ShipmentRef,
  ShippingLabel,
  WebhookOutcome,
} from '../../src/modules/shipping/core/provider-adapter.js';

/**
 * Test-only providers. They exist so the provider-independent layer can be
 * built and tested before any real carrier's documentation and test
 * credentials are available. Their statuses and fields are invented for
 * tests and never used by real code.
 */

const FULL_POLL_SECONDS = 900;
const MINIMAL_POLL_SECONDS = 3600;
const ALGIERS_CODE = 16;
const BAB_EZZOUAR_CODE = 1605;
const HTTP_OK = 200;

const ok = <T>(value: T): ProviderResult<T> => ({ ok: true, value });
const authFailed = <T>(): ProviderResult<T> => ({ ok: false, error: { kind: 'auth_failed', message: 'The provider refused the credentials' } });

const MOCK_STATUSES: Readonly<Record<string, NormalizedShipmentStatus>> = {
  registered: 'created',
  picked: 'handed_over',
  moving: 'in_transit',
  with_courier: 'out_for_delivery',
  attempt_failed: 'delivery_failed',
  done: 'delivered',
  going_back: 'returning',
  back_home: 'returned_to_sender',
  voided: 'cancelled',
};

const mapMockStatus = (raw: string): NormalizedShipmentStatus | null => MOCK_STATUSES[raw] ?? null;

const SIGNATURE_HEADER = 'x-mock-signature';
const signatureOf = (secret: string, body: Buffer): string => createHmac('sha256', secret).update(body).digest('hex');

/** Every operation, webhooks signed with HMAC, idempotent creation by reference. */
export class MockFullProvider extends BaseProviderAdapter {
  readonly definition: AdapterDefinition = {
    family: 'mock-full',
    integrationMode: 'direct',
    credentialFields: [
      { key: 'apiToken', label: 'API token', secret: true, required: true },
      { key: 'webhookSecret', label: 'Webhook secret', secret: true, required: true },
    ],
    adapterVersion: 'test',
    docs: null,
  };

  /** Shipments the fake provider holds, by our reference: retries return the same one. */
  readonly created = new Map<string, CreatedShipment>();

  getCapabilities(): ProviderCapabilities {
    return {
      operations: Object.fromEntries(Object.keys(NO_OPERATIONS).map((operation) => [operation, true])) as ProviderCapabilities['operations'],
      deliveryModes: ['home', 'stop_desk'],
      locations: { stopDesks: true, usesOfficialCodes: true },
      rates: { source: 'api', byWeight: true },
      createShipment: { idempotentByReference: true, lookupByReference: true, twoPhase: false },
      cancel: { allowedUntil: 'created' },
      labels: { formats: ['pdf_url'] },
      webhooks: { signature: 'hmac', replayWindowSeconds: null },
      tracking: { pollIntervalSeconds: FULL_POLL_SECONDS },
      cod: { maxAmount: null },
      limits: { requestsPerMinute: null },
    };
  }

  override async testConnection(ctx: ProviderContext): Promise<ProviderResult<ConnectionCheck>> {
    return ctx.credentials.apiToken === 'valid-token' ? ok({ accountLabel: 'Mock merchant' }) : authFailed();
  }

  override async getLocations(): Promise<ProviderResult<ProviderLocations>> {
    return ok({
      locations: [
        { externalWilayaCode: 'W16', externalWilayaName: 'Alger', externalCommuneCode: 'C1605', externalCommuneName: 'Bab Ezzouar', officialWilayaCode: ALGIERS_CODE, officialCommuneCode: BAB_EZZOUAR_CODE, deliverable: true, supportsHome: true, supportsStopDesk: true },
      ],
      stopDesks: [{ externalId: 'SD-1', name: 'Bureau Bab Ezzouar', address: null, externalWilayaCode: 'W16', externalCommuneCode: 'C1605' }],
    });
  }

  override async getRates(): Promise<ProviderResult<readonly ProviderRate[]>> {
    return ok([{ externalWilayaCode: 'W16', officialWilayaCode: ALGIERS_CODE, deliveryMode: 'home', maxWeightGrams: null, carrierCost: '400.00', returnCost: '200.00' }]);
  }

  override async createShipment(_ctx: ProviderContext, request: CreateShipmentRequest): Promise<ProviderResult<CreatedShipment>> {
    const existing = this.created.get(request.reference);
    if (existing) return ok(existing);
    const shipment = { externalId: `ext-${request.reference}`, trackingNumber: `MF-${this.created.size + 1}`, labelUrl: null, carrierCost: '400.00' };
    this.created.set(request.reference, shipment);
    return ok(shipment);
  }

  override async findShipmentByReference(_ctx: ProviderContext, reference: string): Promise<ProviderResult<CreatedShipment | null>> {
    return ok(this.created.get(reference) ?? null);
  }

  override async cancelShipment(): Promise<ProviderResult<void>> {
    return ok(undefined);
  }

  override async trackShipment(ctx: ProviderContext, refs: readonly ShipmentRef[]): Promise<ProviderResult<readonly NormalizedShipmentEvent[]>> {
    return ok(refs.map((ref) => ({ trackingNumber: ref.trackingNumber, status: mapMockStatus('moving'), rawStatus: 'moving', occurredAt: ctx.now(), description: null, location: null, reasonCode: null })));
  }

  override async getShippingLabel(_ctx: ProviderContext, ref: ShipmentRef): Promise<ProviderResult<ShippingLabel>> {
    return ok({ kind: 'pdf_url', url: `https://labels.mock.example/${ref.trackingNumber}.pdf` });
  }

  override async handleWebhook(ctx: ProviderContext, request: RawWebhookRequest): Promise<ProviderResult<WebhookOutcome>> {
    const given = Buffer.from(request.headers[SIGNATURE_HEADER] ?? '', 'hex');
    const expected = Buffer.from(signatureOf(ctx.credentials.webhookSecret ?? '', request.rawBody), 'hex');
    const signatureValid = given.length === expected.length && given.length > 0 && timingSafeEqual(given, expected);
    if (!signatureValid) return ok({ signatureValid: false, externalEventId: null, events: [] });
    const body = JSON.parse(request.rawBody.toString('utf8')) as { id: string; tracking: string; status: string; at: string };
    return ok({
      signatureValid: true,
      externalEventId: body.id,
      events: [{ trackingNumber: body.tracking, status: mapMockStatus(body.status), rawStatus: body.status, occurredAt: new Date(body.at), description: null, location: null, reasonCode: null }],
    });
  }

  mapStatus(raw: string): NormalizedShipmentStatus | null {
    return mapMockStatus(raw);
  }
}

/** Few operations: no labels, no cancel, no webhooks (polling only), rates entered by hand. */
export class MockMinimalProvider extends BaseProviderAdapter {
  readonly definition: AdapterDefinition = {
    family: 'mock-minimal',
    integrationMode: 'direct',
    credentialFields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }],
    adapterVersion: 'test',
    docs: null,
  };

  getCapabilities(): ProviderCapabilities {
    return {
      ...MINIMAL_CAPABILITIES,
      operations: { ...NO_OPERATIONS, testConnection: true, createShipment: true, trackShipment: true },
      deliveryModes: ['home'],
      createShipment: { idempotentByReference: false, lookupByReference: false, twoPhase: false },
      tracking: { pollIntervalSeconds: MINIMAL_POLL_SECONDS },
    };
  }

  override async testConnection(ctx: ProviderContext): Promise<ProviderResult<ConnectionCheck>> {
    return ctx.credentials.apiKey ? ok({ accountLabel: null }) : authFailed();
  }

  override async createShipment(_ctx: ProviderContext, request: CreateShipmentRequest): Promise<ProviderResult<CreatedShipment>> {
    return ok({ externalId: null, trackingNumber: `MM-${request.reference}`, labelUrl: null, carrierCost: null });
  }

  override async trackShipment(ctx: ProviderContext, refs: readonly ShipmentRef[]): Promise<ProviderResult<readonly NormalizedShipmentEvent[]>> {
    return ok(refs.map((ref) => ({ trackingNumber: ref.trackingNumber, status: mapMockStatus('done'), rawStatus: 'done', occurredAt: ctx.now(), description: null, location: null, reasonCode: null })));
  }

  mapStatus(raw: string): NormalizedShipmentStatus | null {
    return mapMockStatus(raw);
  }
}

/** One adapter, several providers on their own hosts (like a shared delivery platform). */
export class MockFamilyProvider extends BaseProviderAdapter {
  readonly definition: AdapterDefinition = {
    family: 'mock-family',
    integrationMode: 'direct',
    credentialFields: [{ key: 'token', label: 'API token', secret: true, required: true }],
    adapterVersion: 'test',
    docs: null,
  };

  getCapabilities(): ProviderCapabilities {
    return { ...MINIMAL_CAPABILITIES, operations: { ...NO_OPERATIONS, testConnection: true } };
  }

  /** Calls the provider's own host: proves each provider of the family is reached at its base URL. */
  override async testConnection(ctx: ProviderContext): Promise<ProviderResult<ConnectionCheck>> {
    if (!ctx.baseUrl) return { ok: false, error: { kind: 'not_configured', message: 'This provider has no API host' } };
    const response = await ctx.http.send({ method: 'GET', url: `${ctx.baseUrl}/ping`, headers: { authorization: `Bearer ${ctx.credentials.token ?? ''}` }, operation: 'test_connection' });
    return response.status === HTTP_OK ? ok({ accountLabel: new URL(ctx.baseUrl).hostname }) : authFailed();
  }

  mapStatus(raw: string): NormalizedShipmentStatus | null {
    return mapMockStatus(raw);
  }
}

export const MOCK_KNOWN_STATUSES = Object.keys(MOCK_STATUSES);
export const signMockWebhook = signatureOf;
export const MOCK_SIGNATURE_HEADER = SIGNATURE_HEADER;
