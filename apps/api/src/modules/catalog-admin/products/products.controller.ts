import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AdminProduct, AdminProductsPage, BulkStatusResult } from '@nuvora/contracts';
import { CONTENT_LOCALES, type ContentLocale } from '@nuvora/validation';
import { RequirePermissions } from '../../../common/auth/decorators.js';
import { ProductAttributeValuesDto } from './attribute-values.dto.js';
import { AttributeValuesService } from './attribute-values.service.js';
import { BulkIdsDto, BulkStatusDto, CreateProductDto, ProductsQuery, ProductTranslationDto, UpdateProductDto } from './products.dto.js';
import { ProductsListService } from './products-list.service.js';
import { ProductsService } from './products.service.js';

const toLocale = (value: string): ContentLocale => {
  const locale = CONTENT_LOCALES.find((candidate) => candidate === value);
  if (!locale) throw new BadRequestException({ message: 'Unknown language', code: 'unknown_locale' });
  return locale;
};

@ApiTags('products (back office)')
@ApiBearerAuth()
@Controller('products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly productsList: ProductsListService,
    private readonly attributeValues: AttributeValuesService,
  ) {}

  @Get()
  @RequirePermissions('products.read')
  async list(@Query() query: ProductsQuery): Promise<AdminProductsPage> {
    return this.productsList.list(query);
  }

  @Post()
  @RequirePermissions('products.write')
  async create(@Body() input: CreateProductDto): Promise<AdminProduct> {
    return this.products.create(input);
  }

  @Post('bulk/status')
  @RequirePermissions('products.publish')
  @HttpCode(HttpStatus.OK)
  async bulkStatus(@Body() input: BulkStatusDto): Promise<BulkStatusResult> {
    return this.products.bulkStatus(input.ids, input.status);
  }

  @Post('bulk/delete')
  @RequirePermissions('products.delete')
  @HttpCode(HttpStatus.OK)
  async bulkDelete(@Body() input: BulkIdsDto): Promise<{ deleted: number }> {
    return { deleted: await this.products.remove(input.ids) };
  }

  @Get(':id')
  @RequirePermissions('products.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<AdminProduct> {
    return this.products.get(id);
  }

  @Patch(':id')
  @RequirePermissions('products.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() input: UpdateProductDto): Promise<AdminProduct> {
    return this.products.update(id, input);
  }

  @Delete(':id')
  @RequirePermissions('products.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.products.removeOne(id);
  }

  @Put(':id/translations/:locale')
  @RequirePermissions('products.write')
  async putTranslation(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('locale') locale: string,
    @Body() input: ProductTranslationDto,
  ): Promise<AdminProduct> {
    return this.products.putTranslation(id, toLocale(locale), input);
  }

  @Delete(':id/translations/:locale')
  @RequirePermissions('products.write')
  async removeTranslation(@Param('id', ParseUUIDPipe) id: string, @Param('locale') locale: string): Promise<AdminProduct> {
    return this.products.removeTranslation(id, toLocale(locale));
  }

  @Put(':id/attributes')
  @RequirePermissions('products.write')
  async putAttributes(@Param('id', ParseUUIDPipe) id: string, @Body() input: ProductAttributeValuesDto): Promise<AdminProduct> {
    return this.attributeValues.replace(id, input.values);
  }

  @Post(':id/publish')
  @RequirePermissions('products.publish')
  @HttpCode(HttpStatus.OK)
  async publish(@Param('id', ParseUUIDPipe) id: string): Promise<AdminProduct> {
    return this.products.publish(id);
  }

  @Post(':id/archive')
  @RequirePermissions('products.publish')
  @HttpCode(HttpStatus.OK)
  async archive(@Param('id', ParseUUIDPipe) id: string): Promise<AdminProduct> {
    return this.products.archive(id);
  }
}
