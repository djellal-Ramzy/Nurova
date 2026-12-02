import { CARRIER_REPORTED_STATUSES, type NormalizedShipmentStatus } from '@nuvora/contracts';
import { BaseProviderAdapter, MINIMAL_CAPABILITIES, NO_OPERATIONS } from './base-provider-adapter.js';
import type { AdapterDefinition, ConnectionCheck, ProviderCapabilities, ProviderResult } from './provider-adapter.js';

export const MANUAL_FAMILY = 'manual';

const isNormalizedStatus = (value: string): value is NormalizedShipmentStatus => (CARRIER_REPORTED_STATUSES as readonly string[]).includes(value);

/**
 * Manual shipping: no API. Staff create the shipment outside NUVORA and
 * record the carrier, tracking number and status changes; coverage and
 * prices are entered by hand or imported from the provider's file. Serves
 * every catalogue provider's manual connections, so it needs no credentials
 * and calls nothing.
 */
export class ManualProviderAdapter extends BaseProviderAdapter {
  readonly definition: AdapterDefinition = {
    family: MANUAL_FAMILY,
    integrationMode: 'manual',
    credentialFields: [],
    adapterVersion: '1',
    docs: null,
  };

  getCapabilities(): ProviderCapabilities {
    return { ...MINIMAL_CAPABILITIES, operations: { ...NO_OPERATIONS, testConnection: true } };
  }

  /** Nothing to reach: a manual connection is always usable. */
  override async testConnection(): Promise<ProviderResult<ConnectionCheck>> {
    return { ok: true, value: { accountLabel: null } };
  }

  /** Staff pick from NUVORA's own statuses, so they map to themselves. */
  mapStatus(raw: string): NormalizedShipmentStatus | null {
    return isNormalizedStatus(raw) ? raw : null;
  }
}
