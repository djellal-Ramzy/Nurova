import { Module } from '@nestjs/common';
import { AttributesController } from './attributes/attributes.controller.js';
import { AttributesService } from './attributes/attributes.service.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsListService } from './products/products-list.service.js';
import { ProductsService } from './products/products.service.js';
import { CategoriesController } from './categories/categories.controller.js';
import { CategoriesService } from './categories/categories.service.js';

/** Back-office catalogue structure: categories, attribute definitions and products (products.*). */
@Module({
  imports: [InventoryModule],
  controllers: [CategoriesController, AttributesController, ProductsController],
  providers: [CategoriesService, AttributesService, ProductsService, ProductsListService],
  exports: [CategoriesService, AttributesService, ProductsService],
})
export class CatalogAdminModule {}
