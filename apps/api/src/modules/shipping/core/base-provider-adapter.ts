import { SHIPPING_OPERATIONS, type NormalizedShipmentStatus, type ShippingOperation } from '@nuvora/contracts';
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
  RateRequest,
  RawWebhookRequest,
  ShipmentRef,
  ShippingLabel,
  ShippingProviderAdapter,
  WebhookOutcome,
} from './provider-adapter.js';

/** A clear "this provider does not do that" instead of an exception or a guess. */
export const unsupported = <T>(operation: string): ProviderResult<T> => ({
  ok: false,
  error: { kind: 'unsupported', message: `This provider does not support ${operation}` },
});

/** Every operation off: adapters switch on only what their provider documents. */
export const NO_OPERATIONS: Readonly<Record<ShippingOperation, boolean>> = Object.fromEntries(SHIPPING_OPERATIONS.map((operation) => [operation, false])) as Record<
  ShippingOperation,
  boolean
>;

export const MINIMAL_CAPABILITIES: ProviderCapabilities = {
  operations: NO_OPERATIONS,
  deliveryModes: ['home', 'stop_desk'],
  locations: null,
  rates: { source: 'manual', byWeight: false },
  createShipment: null,
  cancel: null,
  labels: null,
  webhooks: null,
  tracking: null,
  cod: { maxAmount: null },
  limits: { requestsPerMinute: null },
};

/**
 * Base of every adapter: each operation answers `unsupported` until the
 * adapter overrides it, so a provider that lacks an operation behaves
 * predictably. An adapter must also declare the operation in its
 * capabilities (the contract suite checks both agree).
 */
export abstract class BaseProviderAdapter implements ShippingProviderAdapter {
  abstract readonly definition: AdapterDefinition;
  abstract getCapabilities(): ProviderCapabilities;
  abstract mapStatus(raw: string): NormalizedShipmentStatus | null;

  async testConnection(_ctx: ProviderContext): Promise<ProviderResult<ConnectionCheck>> {
    return unsupported('connection tests');
  }

  async getLocations(_ctx: ProviderContext): Promise<ProviderResult<ProviderLocations>> {
    return unsupported('location lists');
  }

  async getRates(_ctx: ProviderContext, _request: RateRequest): Promise<ProviderResult<readonly ProviderRate[]>> {
    return unsupported('rate lists');
  }

  async createShipment(_ctx: ProviderContext, _request: CreateShipmentRequest): Promise<ProviderResult<CreatedShipment>> {
    return unsupported('creating shipments');
  }

  async findShipmentByReference(_ctx: ProviderContext, _reference: string): Promise<ProviderResult<CreatedShipment | null>> {
    return unsupported('finding shipments by reference');
  }

  async cancelShipment(_ctx: ProviderContext, _ref: ShipmentRef): Promise<ProviderResult<void>> {
    return unsupported('cancelling shipments');
  }

  async trackShipment(_ctx: ProviderContext, _refs: readonly ShipmentRef[]): Promise<ProviderResult<readonly NormalizedShipmentEvent[]>> {
    return unsupported('tracking');
  }

  async getShippingLabel(_ctx: ProviderContext, _ref: ShipmentRef): Promise<ProviderResult<ShippingLabel>> {
    return unsupported('labels');
  }

  async handleWebhook(_ctx: ProviderContext, _request: RawWebhookRequest): Promise<ProviderResult<WebhookOutcome>> {
    return unsupported('webhooks');
  }
}
