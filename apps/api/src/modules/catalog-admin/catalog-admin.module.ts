import { Module } from '@nestjs/common';
import { AttributesController } from './attributes/attributes.controller.js';
import { AttributesService } from './attributes/attributes.service.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { ProductMediaController } from './media/product-media.controller.js';
import { ProductMediaService } from './media/product-media.service.js';
import { AttributeValuesService } from './products/attribute-values.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsListService } from './products/products-list.service.js';
import { ProductsService } from './products/products.service.js';
import { VariantsController } from './variants/variants.controller.js';
import { VariantsService } from './variants/variants.service.js';
import { CategoriesController } from './categories/categories.controller.js';
import { CategoriesService } from './categories/categories.service.js';
import { CategoryImageService } from './categories/category-image.service.js';

/** Back-office catalogue structure: categories, attribute definitions and products (products.*). */
@Module({
  imports: [InventoryModule, MediaModule],
  controllers: [CategoriesController, AttributesController, ProductsController, VariantsController, ProductMediaController],
  providers: [CategoriesService, CategoryImageService, AttributesService, ProductsService, ProductsListService, VariantsService, AttributeValuesService, ProductMediaService],
  exports: [CategoriesService, AttributesService, ProductsService],
})
export class CatalogAdminModule {}
