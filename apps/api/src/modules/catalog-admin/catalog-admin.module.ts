import { Module } from '@nestjs/common';
import { AttributesController } from './attributes/attributes.controller.js';
import { AttributesService } from './attributes/attributes.service.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { AttributeValuesService } from './products/attribute-values.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsListService } from './products/products-list.service.js';
import { ProductsService } from './products/products.service.js';
import { VariantsController } from './variants/variants.controller.js';
import { VariantsService } from './variants/variants.service.js';
import { CategoriesController } from './categories/categories.controller.js';
import { CategoriesService } from './categories/categories.service.js';

/** Back-office catalogue structure: categories, attribute definitions and products (products.*). */
@Module({
  imports: [InventoryModule],
  controllers: [CategoriesController, AttributesController, ProductsController, VariantsController],
  providers: [CategoriesService, AttributesService, ProductsService, ProductsListService, VariantsService, AttributeValuesService],
  exports: [CategoriesService, AttributesService, ProductsService],
})
export class CatalogAdminModule {}
