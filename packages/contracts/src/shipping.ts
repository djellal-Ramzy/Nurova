/**
 * Provider-independent shipping vocabulary (spec §8). The database enforces
 * the same lists (CHECK constraints, migration 0023). No provider is named
 * here: provider codes come from the catalogue.
 */

export const DELIVERY_MODES = ['home', 'stop_desk'] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

/** How NUVORA reaches a provider: its own API, a verified aggregator, or not at all (staff record shipments). */
export const INTEGRATION_MODES = ['direct', 'aggregator', 'manual'] as const;
export type IntegrationMode = (typeof INTEGRATION_MODES)[number];

/** How far a catalogue provider is: listed only, docs being obtained, reviewed, adapter shipped. */
export const CATALOGUE_STATUSES = ['listed', 'docs_pending', 'docs_reviewed', 'adapter_available', 'retired'] as const;
export type CatalogueStatus = (typeof CATALOGUE_STATUSES)[number];

/** A connection either records shipments by hand or works through the provider's adapter. */
export const CONNECTION_MODES = ['manual', 'api'] as const;
export type ConnectionMode = (typeof CONNECTION_MODES)[number];

export const CONNECTION_STATUSES = ['untested', 'connected', 'failing', 'disabled', 'disconnected'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/** Where locations, stop desks and rates came from (always shown to staff). */
export const SHIPPING_DATA_SOURCES = ['provider_api', 'provider_file', 'manual'] as const;
export type ShippingDataSource = (typeof SHIPPING_DATA_SOURCES)[number];

/** Shipment lifecycle, separate from order, payment, confirmation and return statuses (spec §8.4). */
export const SHIPMENT_STATUSES = [
  'pending_creation',
  'creation_failed',
  'creation_unknown',
  'created',
  'handed_over',
  'in_transit',
  'out_for_delivery',
  'delivery_failed',
  'delivered',
  'returning',
  'returned_to_sender',
  'cancelled',
] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/** What a provider's own status can map to: every status a carrier can report (creation states are NUVORA's own). */
export const CARRIER_REPORTED_STATUSES = [
  'created',
  'handed_over',
  'in_transit',
  'out_for_delivery',
  'delivery_failed',
  'delivered',
  'returning',
  'returned_to_sender',
  'cancelled',
] as const satisfies readonly ShipmentStatus[];
export type NormalizedShipmentStatus = (typeof CARRIER_REPORTED_STATUSES)[number];

/** Our secret webhook URL for a provider without signatures (path under the API origin), shown once. */
export type ShippingWebhookUrl = { path: string };

export const SHIPPING_OPERATIONS = [
  'testConnection',
  'getLocations',
  'getRates',
  'createShipment',
  'cancelShipment',
  'trackShipment',
  'getShippingLabel',
  'handleWebhook',
] as const;
export type ShippingOperation = (typeof SHIPPING_OPERATIONS)[number];

// ---------------------------------------------------------------------
// Settings → Shipping Providers (back office)
// ---------------------------------------------------------------------

/** A field of a provider's connection form; secret fields are write-only. */
export type ShippingCredentialField = { key: string; label: string; secret: boolean; required: boolean };

/** One catalogue provider as the owner browses it. */
export type ShippingProviderItem = {
  id: string;
  code: string;
  name: string;
  integrationMode: IntegrationMode;
  catalogueStatus: CatalogueStatus;
  website: string | null;
  /** "manual" always; "api" once an adapter for this provider exists. */
  connectionModes: ConnectionMode[];
  /** Fields to connect through the API (empty when only manual is possible). */
  credentialFields: ShippingCredentialField[];
  /** What the API adapter can do; null when there is none. */
  operations: Record<ShippingOperation, boolean> | null;
  apiDeliveryModes: DeliveryMode[] | null;
};

export type ShippingConnectionView = {
  id: string;
  provider: { id: string; code: string; name: string };
  label: string;
  connectionMode: ConnectionMode;
  status: ConnectionStatus;
  enabledModes: DeliveryMode[];
  isDefault: boolean;
  fromWilayaId: number | null;
  lastTestedAt: string | null;
  lastError: string | null;
  disconnectedAt: string | null;
  createdAt: string;
  /** Each value reduced to its last 4 characters at most; only for staff allowed to manage integrations. Never the secrets themselves. */
  maskedCredentials: Record<string, string> | null;
};

export type CreateShippingConnectionRequest = {
  providerId: string;
  label: string;
  connectionMode: ConnectionMode;
  enabledModes?: DeliveryMode[];
  fromWilayaId?: number | null;
  /** API connections only, by credential field key. */
  credentials?: Record<string, string>;
};

export type UpdateShippingConnectionRequest = {
  label?: string;
  enabledModes?: DeliveryMode[];
  fromWilayaId?: number | null;
  /** false disables the connection; true re-enables it (an API connection must be tested again). */
  enabled?: boolean;
};

export type RotateShippingCredentialsRequest = { credentials: Record<string, string> };

// ---------------------------------------------------------------------
// Locations, coverage and synchronisation
// ---------------------------------------------------------------------

export const MAPPING_STATUSES = ['suggested', 'confirmed', 'rejected'] as const;
export type MappingStatus = (typeof MAPPING_STATUSES)[number];
export type MappingMatchMethod = 'code' | 'name_suggestion' | 'manual';

/** One provider location placed on NUVORA's wilayas and communes (also the connection's coverage). */
export type ShippingMappingView = {
  id: string;
  wilaya: { id: number; nameFr: string; nameAr: string } | null;
  commune: { id: number; nameFr: string; nameAr: string } | null;
  externalCode: string;
  externalName: string | null;
  status: MappingStatus;
  matchMethod: MappingMatchMethod;
  source: ShippingDataSource;
  isDeliverable: boolean | null;
  supportsHome: boolean | null;
  supportsStopDesk: boolean | null;
  syncedAt: string;
};

export type ShippingMappingsPage = { items: ShippingMappingView[]; total: number; page: number; pageSize: number };

/** Staff decision on a mapping: confirm it, reject it, or correct where it points. */
export type UpdateShippingMappingRequest = { status: 'confirmed' | 'rejected'; wilayaId?: number; communeId?: number | null };

/** Coverage entered by hand (any connection, e.g. a provider without a location API). */
export type CreateShippingMappingRequest = { wilayaId: number; communeId?: number | null; supportsHome?: boolean; supportsStopDesk?: boolean };

export const SYNC_RUN_KINDS = ['locations', 'stop_desks', 'rates'] as const;
export type SyncRunKind = (typeof SYNC_RUN_KINDS)[number];
export type SyncRunStatus = 'running' | 'succeeded' | 'partial' | 'failed';

export type SyncRunView = {
  id: string;
  kind: SyncRunKind;
  trigger: 'schedule' | 'manual' | 'file_import';
  status: SyncRunStatus;
  fileName: string | null;
  counts: Record<string, unknown> | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type SyncRunsResponse = {
  /** The last good synchronisation of each kind: the data checkout uses comes from it. */
  lastSucceeded: Record<SyncRunKind, SyncRunView | null>;
  runs: SyncRunView[];
};

// ---------------------------------------------------------------------
// Rates and routing rules
// ---------------------------------------------------------------------

export const RATE_SOURCES = ['api_sync', 'provider_file', 'manual'] as const;
export type RateSource = (typeof RATE_SOURCES)[number];

export type ShippingRateView = {
  id: string;
  wilaya: { id: number; nameFr: string; nameAr: string };
  deliveryMode: DeliveryMode;
  /** Upper bound of the weight band; null = the default band. */
  maxWeightGrams: number | null;
  /** Charged to the customer. */
  customerFee: string;
  /** Paid to the provider. */
  carrierCost: string;
  returnCost: string | null;
  extraPerKg: string | null;
  source: RateSource;
  isActive: boolean;
  syncedAt: string | null;
  /** Provider-synchronised rates only: false once older than the freshness setting (hidden from checkout). */
  fresh: boolean;
};

export type CreateShippingRateRequest = {
  wilayaId: number;
  deliveryMode: DeliveryMode;
  maxWeightGrams?: number | null;
  customerFee: string;
  carrierCost: string;
  returnCost?: string | null;
  extraPerKg?: string | null;
};

export type UpdateShippingRateRequest = Partial<Omit<CreateShippingRateRequest, 'wilayaId' | 'deliveryMode' | 'maxWeightGrams'>> & { isActive?: boolean };

/** Which provider serves a destination first (lower priority first); a null field matches everything. */
export type ShippingRuleView = {
  id: string;
  provider: { id: string; code: string; name: string };
  wilayaId: number | null;
  deliveryMode: DeliveryMode | null;
  minWeightGrams: number | null;
  maxWeightGrams: number | null;
  priority: number;
  /** Order subtotal from which delivery is free for the customer. */
  freeShippingMin: string | null;
  isActive: boolean;
};

export type CreateShippingRuleRequest = {
  providerId: string;
  wilayaId?: number | null;
  deliveryMode?: DeliveryMode | null;
  minWeightGrams?: number | null;
  maxWeightGrams?: number | null;
  priority?: number;
  freeShippingMin?: string | null;
};

export type UpdateShippingRuleRequest = Partial<Omit<CreateShippingRuleRequest, 'providerId'>> & { isActive?: boolean };

// ---------------------------------------------------------------------
// Coverage and rate file import (NUVORA CSV templates)
// ---------------------------------------------------------------------

export const SHIPPING_IMPORT_KINDS = ['coverage', 'rates'] as const;
export type ShippingImportKind = (typeof SHIPPING_IMPORT_KINDS)[number];

export type ShippingImportRequest = {
  kind: ShippingImportKind;
  fileName: string;
  /** The CSV text (UTF-8). */
  content: string;
  /** true: check only, nothing is saved. */
  dryRun: boolean;
};

export type ShippingImportError = { line: number; field: string | null; message: string };

export type ShippingImportResult = {
  kind: ShippingImportKind;
  dryRun: boolean;
  /** Saved: only when not a dry run and the whole file is valid (all or nothing). */
  applied: boolean;
  rowCount: number;
  /** At most the first 200 problems, each with its line in the file. */
  errors: ShippingImportError[];
  counts: { saved: number; keptOther: number; deactivated: number } | null;
  runId: string | null;
};

// ---------------------------------------------------------------------
// Checkout delivery options (public; local data only, no provider call)
// ---------------------------------------------------------------------

/** Where the parcel weight came from: the cart's variants, or the store default (some variant had none). */
export type ParcelWeightSource = 'variants' | 'default' | 'mixed';

export type DeliveryOptionStopDesk = { id: string; name: string; address: string | null; communeId: number | null };

export type DeliveryOption = {
  connectionId: string;
  provider: { code: string; name: string };
  deliveryMode: DeliveryMode;
  /** What the customer pays, decimal string ("0.00" when free). */
  fee: string;
  freeShipping: boolean;
  /** Subtotal from which delivery would be free, when a rule sets one. */
  freeShippingMin: string | null;
  /** Stop-desk options only: the desks to choose from (the commune's, else the wilaya's). */
  stopDesks: DeliveryOptionStopDesk[];
};

export type DeliveryOptionsResponse = {
  destination: { wilayaId: number; communeId: number };
  weightGrams: number;
  weightSource: ParcelWeightSource;
  /** Whether the customer chooses the carrier (store setting), or only home vs stop desk. */
  customerSelectsProvider: boolean;
  /** False: delivery is not available to this commune yet (the order cannot be placed). */
  available: boolean;
  options: DeliveryOption[];
};

/** A shipment as staff see it (task E1). */
export type ShipmentView = {
  id: string;
  orderId: string;
  status: ShipmentStatus;
  providerName: string;
  createdVia: 'api' | 'manual';
  /** 1 for the first request of an order, then 2, 3… after failures. */
  attempt: number;
  trackingNumber: string | null;
  trackingUrl: string | null;
  /** The provider can give a label (stored link, or the operation is supported). */
  labelAvailable: boolean;
  /** The provider can cancel it now. */
  cancellable: boolean;
  lastError: string | null;
  createdAt: string;
};

/** One order of a bulk request: the new shipment, or why none was requested. */
export type BulkShipmentResult = { orderId: string; ok: true; shipment: ShipmentView } | { orderId: string; ok: false; code: string; message: string };

/**
 * Resolving a creation with an unknown outcome: look it up at the provider
 * (when it documents a lookup), record what staff found there, or confirm it
 * was not created (a new attempt can then be requested).
 */
export type ReconcileShipmentRequest = { action: 'lookup' } | { action: 'found'; trackingNumber: string; externalId?: string } | { action: 'not_created' };

export type CancelShipmentRequest = { reasonCode: string; comment?: string };

/** A label: a link to the provider's PDF (bytes are streamed as application/pdf instead). */
export type ShipmentLabelLink = { url: string };

/** A parcel given to a carrier outside any API (task E2). */
export type ManualShipmentRequest = {
  /** A catalogue provider; the order's own provider when left out. */
  providerId?: string;
  /** The real carrier when it differs from the provider. */
  carrierName?: string;
  trackingNumber: string;
  /** An https tracking page, or a template with {tracking} in it. */
  trackingUrl?: string;
};

/** Statuses staff may record by hand for a manual shipment (cancelling has its own action). */
export const MANUAL_SHIPMENT_STATUSES = ['handed_over', 'in_transit', 'out_for_delivery', 'delivery_failed', 'delivered', 'returning', 'returned_to_sender'] as const;
export type ManualShipmentStatus = (typeof MANUAL_SHIPMENT_STATUSES)[number];

export type ManualShipmentStatusRequest = {
  status: ManualShipmentStatus;
  /** When it happened (ISO); now when left out. Never in the future. */
  occurredAt?: string;
  note?: string;
  /** For "returning": why the parcel comes back (RETURN_REASONS). */
  reasonCode?: string;
};
