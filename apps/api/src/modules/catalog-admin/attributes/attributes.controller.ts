import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AttributeDefinitionView, AttributeOptionView } from '@nuvora/contracts';
import { RequirePermissions } from '../../../common/auth/decorators.js';
import { CreateAttributeDto, CreateAttributeOptionDto, UpdateAttributeDto, UpdateAttributeOptionDto } from './attributes.dto.js';
import { AttributesService } from './attributes.service.js';

@ApiTags('attributes (back office)')
@ApiBearerAuth()
@Controller('attributes')
export class AttributesController {
  constructor(private readonly attributes: AttributesService) {}

  @Get()
  @RequirePermissions('products.read')
  async list(): Promise<AttributeDefinitionView[]> {
    return this.attributes.list();
  }

  @Post()
  @RequirePermissions('products.write')
  async create(@Body() input: CreateAttributeDto): Promise<AttributeDefinitionView> {
    return this.attributes.create(input);
  }

  @Patch(':id')
  @RequirePermissions('products.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() input: UpdateAttributeDto): Promise<AttributeDefinitionView> {
    return this.attributes.update(id, input);
  }

  @Delete(':id')
  @RequirePermissions('products.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.attributes.remove(id);
  }

  @Post(':id/options')
  @RequirePermissions('products.write')
  async addOption(@Param('id', ParseUUIDPipe) id: string, @Body() input: CreateAttributeOptionDto): Promise<AttributeOptionView> {
    return this.attributes.addOption(id, input);
  }

  @Patch(':id/options/:optionId')
  @RequirePermissions('products.write')
  async updateOption(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('optionId', ParseUUIDPipe) optionId: string,
    @Body() input: UpdateAttributeOptionDto,
  ): Promise<AttributeOptionView> {
    return this.attributes.updateOption(id, optionId, input);
  }

  @Delete(':id/options/:optionId')
  @RequirePermissions('products.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeOption(@Param('id', ParseUUIDPipe) id: string, @Param('optionId', ParseUUIDPipe) optionId: string): Promise<void> {
    await this.attributes.removeOption(id, optionId);
  }
}
