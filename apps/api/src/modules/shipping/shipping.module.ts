import { Global, Module } from '@nestjs/common';
import { CatalogueSyncService } from './catalogue-sync.service.js';
import { ProviderHttpClientFactory } from './core/provider-http-client.js';
import { ProviderRegistry } from './core/provider-registry.js';

/**
 * Provider-independent shipping. Global: Orders and Checkout reach shipping
 * only through this module's services, never through an adapter.
 */
@Global()
@Module({
  providers: [ProviderRegistry, ProviderHttpClientFactory, CatalogueSyncService],
  exports: [ProviderRegistry, ProviderHttpClientFactory, CatalogueSyncService],
})
export class ShippingModule {}
