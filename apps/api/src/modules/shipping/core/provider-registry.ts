import { Injectable } from '@nestjs/common';
import { MANUAL_FAMILY, ManualProviderAdapter } from './manual-provider-adapter.js';
import type { ShippingProviderAdapter } from './provider-adapter.js';

/** What the registry needs to know about a connection to pick its adapter. */
export type AdapterTarget = {
  /** A connection row stores it as text (CHECK manual | api). */
  connectionMode: string;
  provider: { apiFamily: string; isSupported: boolean };
};

/**
 * Adapters by API family. Manual connections (any provider) use the manual
 * adapter; API connections use their provider's family adapter, which exists
 * only once that provider's official documentation has been reviewed
 * (task P1 registers it here). No other code picks an adapter.
 */
@Injectable()
export class ProviderRegistry {
  private readonly adapters = new Map<string, ShippingProviderAdapter>();
  private readonly manual = new ManualProviderAdapter();

  register(adapter: ShippingProviderAdapter): void {
    const { family } = adapter.definition;
    if (family === MANUAL_FAMILY || this.adapters.has(family)) throw new Error(`An adapter is already registered for family "${family}"`);
    this.adapters.set(family, adapter);
  }

  hasApiAdapter(family: string): boolean {
    return this.adapters.has(family);
  }

  apiAdapter(family: string): ShippingProviderAdapter | null {
    return this.adapters.get(family) ?? null;
  }

  manualAdapter(): ShippingProviderAdapter {
    return this.manual;
  }

  /** Null when an API connection's provider has no adapter (any more): it cannot be used until one exists. */
  adapterFor(target: AdapterTarget): ShippingProviderAdapter | null {
    if (target.connectionMode === 'manual') return this.manual;
    if (!target.provider.isSupported) return null;
    return this.apiAdapter(target.provider.apiFamily);
  }
}
