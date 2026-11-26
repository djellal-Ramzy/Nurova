import { Module } from '@nestjs/common';
import { AttributesController } from './attributes/attributes.controller.js';
import { AttributesService } from './attributes/attributes.service.js';
import { CategoriesController } from './categories/categories.controller.js';
import { CategoriesService } from './categories/categories.service.js';

/** Back-office catalogue structure: categories and attribute definitions (products.read / products.write). */
@Module({
  controllers: [CategoriesController, AttributesController],
  providers: [CategoriesService, AttributesService],
  exports: [CategoriesService, AttributesService],
})
export class CatalogAdminModule {}
