import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { CategoryAttributeView, CategoryNode, MediaSignature } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser, RequirePermissions } from '../../../common/auth/decorators.js';
import { AttachMediaDto } from '../media/product-media.dto.js';
import { CategoryImageService } from './category-image.service.js';
import { CategoriesService } from './categories.service.js';
import { CategoryAttributesDto, CreateCategoryDto, DeleteCategoryQuery, MoveCategoryDto, UpdateCategoryDto } from './categories.dto.js';

@ApiTags('categories (back office)')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(
    private readonly categories: CategoriesService,
    private readonly images: CategoryImageService,
  ) {}

  @Get()
  @RequirePermissions('products.read')
  async tree(): Promise<CategoryNode[]> {
    return this.categories.tree();
  }

  @Post()
  @RequirePermissions('products.write')
  async create(@Body() input: CreateCategoryDto): Promise<CategoryNode> {
    return this.categories.create(input);
  }

  @Patch(':id')
  @RequirePermissions('products.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() input: UpdateCategoryDto): Promise<CategoryNode> {
    return this.categories.update(id, input);
  }

  /** Signed parameters for one category picture upload (503 when media storage is not configured). */
  @Post('media/signatures')
  @RequirePermissions('products.write')
  async signImage(@CurrentUser() actor: AuthenticatedUser): Promise<MediaSignature> {
    return this.images.sign(actor.id);
  }

  @Put(':id/image')
  @RequirePermissions('products.write')
  async setImage(@Param('id', ParseUUIDPipe) id: string, @Body() input: AttachMediaDto): Promise<CategoryNode> {
    return this.images.set(id, input.publicId);
  }

  @Delete(':id/image')
  @RequirePermissions('products.write')
  async clearImage(@Param('id', ParseUUIDPipe) id: string): Promise<CategoryNode> {
    return this.images.clear(id);
  }

  @Post(':id/move')
  @RequirePermissions('products.write')
  @HttpCode(HttpStatus.OK)
  async move(@Param('id', ParseUUIDPipe) id: string, @Body() input: MoveCategoryDto): Promise<CategoryNode> {
    return this.categories.move(id, input);
  }

  @Delete(':id')
  @RequirePermissions('products.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Query() query: DeleteCategoryQuery): Promise<void> {
    await this.categories.remove(id, query.force ?? false);
  }

  @Get(':id/attributes')
  @RequirePermissions('products.read')
  async attributes(@Param('id', ParseUUIDPipe) id: string): Promise<CategoryAttributeView[]> {
    return this.categories.attributes(id);
  }

  @Put(':id/attributes')
  @RequirePermissions('products.write')
  async setAttributes(@Param('id', ParseUUIDPipe) id: string, @Body() input: CategoryAttributesDto): Promise<CategoryAttributeView[]> {
    return this.categories.setAttributes(id, input.items);
  }
}
