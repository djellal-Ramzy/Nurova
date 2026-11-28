import { Global, Module } from '@nestjs/common';
import { CatalogueSyncService } from './catalogue-sync.service.js';
import { ConnectionContextFactory } from './connections/connection-context.factory.js';
import { ShippingConnectionsController } from './connections/connections.controller.js';
import { ShippingConnectionsService } from './connections/connections.service.js';
import { ProviderHttpClientFactory } from './core/provider-http-client.js';
import { ProviderRegistry } from './core/provider-registry.js';
import { LocationMappingsService } from './locations/location-mappings.service.js';
import { LocationSyncService } from './locations/location-sync.service.js';
import { ShippingLocationsController } from './locations/locations.controller.js';

/**
 * Provider-independent shipping. Global: Orders and Checkout reach shipping
 * only through this module's services, never through an adapter.
 */
@Global()
@Module({
  controllers: [ShippingConnectionsController, ShippingLocationsController],
  providers: [ProviderRegistry, ProviderHttpClientFactory, CatalogueSyncService, ConnectionContextFactory, ShippingConnectionsService, LocationSyncService, LocationMappingsService],
  exports: [ProviderRegistry, ProviderHttpClientFactory, CatalogueSyncService, ConnectionContextFactory, ShippingConnectionsService, LocationSyncService, LocationMappingsService],
})
export class ShippingModule {}
