import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { CategoryAttributeView, CategoryNode } from '@nuvora/contracts';
import { RequirePermissions } from '../../../common/auth/decorators.js';
import { CategoriesService } from './categories.service.js';
import { CategoryAttributesDto, CreateCategoryDto, DeleteCategoryQuery, MoveCategoryDto, UpdateCategoryDto } from './categories.dto.js';

@ApiTags('categories (back office)')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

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
