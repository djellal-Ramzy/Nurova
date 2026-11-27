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
