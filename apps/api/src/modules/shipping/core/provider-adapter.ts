import type { DeliveryMode, IntegrationMode, NormalizedShipmentStatus, ShippingOperation } from '@nuvora/contracts';
import type { ProviderHttpClient } from './provider-http-client.js';

/**
 * The contract every shipping provider adapter implements (spec §8.3).
 * Adapters contain only what the provider's official documentation states:
 * no invented endpoint, field, authentication method or capability. Orders
 * and Checkout never see an adapter; they talk to ShippingService.
 */

/** A field of the connection form: what the owner types to connect. */
export type CredentialField = {
  readonly key: string;
  readonly label: string;
  /** Write-only: encrypted, never shown again, never logged. */
  readonly secret: boolean;
  readonly required: boolean;
};

/** What an adapter is: one per API family (one adapter can serve several catalogue providers). */
export type AdapterDefinition = {
  /** delivery_providers.api_family of the providers it serves. */
  readonly family: string;
  readonly integrationMode: IntegrationMode;
  readonly credentialFields: readonly CredentialField[];
  readonly adapterVersion: string;
  /** Official documentation the adapter was written from, and when it was reviewed. */
  readonly docs: { readonly url: string; readonly reviewedAt: string } | null;
};

export type ProviderCapabilities = {
  readonly operations: Readonly<Record<ShippingOperation, boolean>>;
  readonly deliveryModes: readonly DeliveryMode[];
  readonly locations: { readonly stopDesks: boolean; readonly usesOfficialCodes: boolean } | null;
  readonly rates: { readonly source: 'api' | 'manual'; readonly byWeight: boolean };
  readonly createShipment: { readonly idempotentByReference: boolean; readonly lookupByReference: boolean; readonly twoPhase: boolean } | null;
  readonly cancel: { readonly allowedUntil: 'created' | 'handed_over' } | null;
  readonly labels: { readonly formats: readonly ('pdf_url' | 'pdf_bytes')[] } | null;
  readonly webhooks: { readonly signature: 'hmac' | 'token' | 'none'; readonly replayWindowSeconds: number | null } | null;
  readonly tracking: { readonly pollIntervalSeconds: number } | null;
  readonly cod: { readonly maxAmount: string | null };
  /** From the provider's documentation only; null when it states none. */
  readonly limits: { readonly requestsPerMinute: number | null };
};

export const PROVIDER_ERROR_KINDS = [
  'unsupported',
  'not_configured',
  'auth_failed',
  'validation',
  'not_found',
  'rate_limited',
  'temporary',
  'rejected',
  'unknown_outcome',
] as const;
export type ProviderErrorKind = (typeof PROVIDER_ERROR_KINDS)[number];

export type ProviderError = {
  readonly kind: ProviderErrorKind;
  /** Safe to show staff: never a secret, never personal data. */
  readonly message: string;
  readonly fields?: Readonly<Record<string, string>>;
  readonly retryAfterSeconds?: number;
  /** The provider's own error code, sanitised. */
  readonly providerCode?: string;
};

export type ProviderResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ProviderError };

export type ProviderContext = {
  readonly connectionId: string;
  /** Decrypted for this call only. */
  readonly credentials: Readonly<Record<string, string>>;
  readonly settings: Readonly<Record<string, unknown>>;
  /** The provider's own host within its family (delivery_providers.base_url). */
  readonly baseUrl: string | null;
  readonly http: ProviderHttpClient;
  readonly now: () => Date;
};

export type ConnectionCheck = { readonly accountLabel: string | null; readonly capabilities?: Partial<ProviderCapabilities> };

export type ProviderLocation = {
  /** The provider's own ids and names. */
  readonly externalWilayaCode: string;
  readonly externalWilayaName: string | null;
  readonly externalCommuneCode: string | null;
  readonly externalCommuneName: string | null;
  /** Official codes when the provider documents that it uses them. */
  readonly officialWilayaCode: number | null;
  readonly officialCommuneCode: number | null;
  readonly deliverable: boolean;
  readonly supportsHome: boolean | null;
  readonly supportsStopDesk: boolean | null;
};

export type ProviderStopDesk = {
  readonly externalId: string;
  readonly name: string;
  readonly address: string | null;
  readonly externalWilayaCode: string;
  readonly externalCommuneCode: string | null;
};

export type ProviderLocations = { readonly locations: readonly ProviderLocation[]; readonly stopDesks: readonly ProviderStopDesk[] };

/** toWilayaCode null: every destination the provider serves (a full grid); adapters that only quote one destination at a time loop as their docs require. */
export type RateRequest = { readonly fromWilayaCode: string | null; readonly toWilayaCode: string | null; readonly toCommuneCode: string | null; readonly weightGrams: number };

export type ProviderRate = {
  readonly externalWilayaCode: string;
  /** The official wilaya code, when the provider documents that it gives one. */
  readonly officialWilayaCode: number | null;
  readonly deliveryMode: DeliveryMode;
  readonly maxWeightGrams: number | null;
  /** What the merchant pays the provider, decimal string. */
  readonly carrierCost: string;
  readonly returnCost: string | null;
};

export type CreateShipmentRequest = {
  /** Our reference, unique per attempt (shipments.idempotency_key); sent where the provider accepts one. */
  readonly reference: string;
  readonly orderNumber: string;
  readonly recipient: { readonly fullName: string; readonly phoneE164: string; readonly phoneAltE164: string | null };
  readonly destination: {
    readonly externalWilayaCode: string;
    readonly externalCommuneCode: string | null;
    readonly addressLine: string | null;
    readonly deliveryMode: DeliveryMode;
    readonly externalStopDeskId: string | null;
  };
  readonly parcel: { readonly weightGrams: number; readonly description: string; readonly declaredValue: string };
  readonly codAmount: string;
  readonly note: string | null;
};

export type CreatedShipment = {
  readonly externalId: string | null;
  readonly trackingNumber: string;
  readonly labelUrl: string | null;
  readonly carrierCost: string | null;
};

export type ShipmentRef = { readonly externalId: string | null; readonly trackingNumber: string };

export type NormalizedShipmentEvent = {
  readonly trackingNumber: string;
  /** Null when the provider's raw status is unknown to the mapping (kept raw, staff alerted). */
  readonly status: NormalizedShipmentStatus | null;
  readonly rawStatus: string;
  readonly occurredAt: Date;
  readonly description: string | null;
  readonly location: string | null;
  readonly reasonCode: string | null;
};

export type ShippingLabel = { readonly kind: 'pdf_url'; readonly url: string } | { readonly kind: 'pdf_bytes'; readonly bytes: Buffer };

export type RawWebhookRequest = {
  readonly method: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly rawBody: Buffer;
  readonly query: Readonly<Record<string, string | undefined>>;
};

export type WebhookOutcome = {
  readonly signatureValid: boolean;
  readonly externalEventId: string | null;
  readonly events: readonly NormalizedShipmentEvent[];
  /** When the provider says it sent the call (signed timestamp), for the replay window; null when it sends none. */
  readonly sentAt?: Date | null;
  /** Some providers verify the URL with a challenge; the response to send back. */
  readonly handshakeResponse?: { readonly status: number; readonly body: string };
};

export interface ShippingProviderAdapter {
  readonly definition: AdapterDefinition;
  getCapabilities(): ProviderCapabilities;
  testConnection(ctx: ProviderContext): Promise<ProviderResult<ConnectionCheck>>;
  getLocations(ctx: ProviderContext): Promise<ProviderResult<ProviderLocations>>;
  getRates(ctx: ProviderContext, request: RateRequest): Promise<ProviderResult<readonly ProviderRate[]>>;
  /** Must be safe to retry with the same reference (see capabilities.createShipment). */
  createShipment(ctx: ProviderContext, request: CreateShipmentRequest): Promise<ProviderResult<CreatedShipment>>;
  /** Resolves an "unknown outcome" without creating a duplicate, when the provider documents a lookup. */
  findShipmentByReference(ctx: ProviderContext, reference: string): Promise<ProviderResult<CreatedShipment | null>>;
  cancelShipment(ctx: ProviderContext, ref: ShipmentRef): Promise<ProviderResult<void>>;
  trackShipment(ctx: ProviderContext, refs: readonly ShipmentRef[]): Promise<ProviderResult<readonly NormalizedShipmentEvent[]>>;
  getShippingLabel(ctx: ProviderContext, ref: ShipmentRef): Promise<ProviderResult<ShippingLabel>>;
  handleWebhook(ctx: ProviderContext, request: RawWebhookRequest): Promise<ProviderResult<WebhookOutcome>>;
  /** Unknown raw status → null: never guessed. */
  mapStatus(raw: string): NormalizedShipmentStatus | null;
}
