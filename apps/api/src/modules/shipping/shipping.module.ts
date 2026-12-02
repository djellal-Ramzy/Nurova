import { Global, Module } from '@nestjs/common';
import { CatalogueSyncService } from './catalogue-sync.service.js';
import { ConnectionContextFactory } from './connections/connection-context.factory.js';
import { ShippingConnectionsController } from './connections/connections.controller.js';
import { ShippingConnectionsService } from './connections/connections.service.js';
import { ProviderHttpClientFactory } from './core/provider-http-client.js';
import { ProviderRegistry } from './core/provider-registry.js';
import { ShippingImportsController } from './imports/imports.controller.js';
import { ShippingImportsService } from './imports/shipping-imports.service.js';
import { LocationMappingsService } from './locations/location-mappings.service.js';
import { DeliveryOptionsController } from './options/delivery-options.controller.js';
import { DeliveryOptionsService } from './options/delivery-options.service.js';
import { LocationSyncService } from './locations/location-sync.service.js';
import { ShippingLocationsController } from './locations/locations.controller.js';
import { RateSyncService } from './rates/rate-sync.service.js';
import { ShippingRatesController } from './rates/rates.controller.js';
import { ShippingRatesService } from './rates/shipping-rates.service.js';
import { ShippingRulesService } from './rates/shipping-rules.service.js';
import { SyncRunsService } from './sync/sync-runs.service.js';

/**
 * Provider-independent shipping. Global: Orders and Checkout reach shipping
 * only through this module's services, never through an adapter.
 */
@Global()
@Module({
  controllers: [ShippingConnectionsController, ShippingLocationsController, ShippingRatesController, ShippingImportsController, DeliveryOptionsController],
  providers: [ProviderRegistry, ProviderHttpClientFactory, CatalogueSyncService, ConnectionContextFactory, ShippingConnectionsService, LocationSyncService, LocationMappingsService, SyncRunsService, ShippingRatesService, RateSyncService, ShippingRulesService, ShippingImportsService, DeliveryOptionsService],
  exports: [ProviderRegistry, ProviderHttpClientFactory, CatalogueSyncService, ConnectionContextFactory, ShippingConnectionsService, LocationSyncService, LocationMappingsService, SyncRunsService, ShippingRatesService, RateSyncService, ShippingRulesService, ShippingImportsService, DeliveryOptionsService],
})
export class ShippingModule {}
