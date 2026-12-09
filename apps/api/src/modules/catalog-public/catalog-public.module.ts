import { Module } from '@nestjs/common';
import { DiscountsModule } from '../discounts/discounts.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { CatalogFiltersService } from './catalog-filters.js';
import { CatalogPublicController } from './catalog-public.controller.js';
import { ProductCardsService } from './product-cards.service.js';
import { PublicCampaignsService } from './public-campaigns.service.js';
import { PublicCategoriesService } from './public-categories.service.js';
import { PublicFacetsService } from './public-facets.service.js';
import { PublicProductsService } from './public-products.service.js';

/** Read-only storefront catalogue under /api/catalog, separate from the back-office catalogue. */
@Module({
  imports: [InventoryModule, MediaModule, DiscountsModule],
  controllers: [CatalogPublicController],
  providers: [CatalogFiltersService, ProductCardsService, PublicProductsService, PublicCategoriesService, PublicCampaignsService, PublicFacetsService],
  exports: [ProductCardsService],
})
export class CatalogPublicModule {}
