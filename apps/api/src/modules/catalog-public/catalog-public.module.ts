import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { CatalogPublicController } from './catalog-public.controller.js';
import { ProductCardsService } from './product-cards.service.js';
import { PublicCategoriesService } from './public-categories.service.js';
import { PublicProductsService } from './public-products.service.js';

/** Read-only storefront catalogue under /api/catalog, separate from the back-office catalogue. */
@Module({
  imports: [InventoryModule, MediaModule],
  controllers: [CatalogPublicController],
  providers: [ProductCardsService, PublicProductsService, PublicCategoriesService],
  exports: [ProductCardsService],
})
export class CatalogPublicModule {}
