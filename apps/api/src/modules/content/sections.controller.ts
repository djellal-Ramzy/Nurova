import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AdminSection, ContentCampaignOption, ContentCategoryOption, ContentProductOption } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { BulkSectionsDto, CreateSectionDto, ProductOptionsQueryDto, SectionOrderDto, UpdateSectionDto } from './sections.dto.js';
import { SectionsService, type SectionActor } from './sections.service.js';

const actorOf = (user: AuthenticatedUser, meta: RequestMetadata): SectionActor => ({ actorId: user.id, ipAddress: meta.ipAddress });

/** Homepage sections in the back office: content.read to look, content.write to change. */
@ApiTags('content sections (back office)')
@ApiBearerAuth()
@Controller('content/sections')
export class SectionsController {
  constructor(private readonly sections: SectionsService) {}

  @Get()
  @RequirePermissions('content.read')
  async list(): Promise<AdminSection[]> {
    return this.sections.list();
  }

  /** The catalogue categories, for the collection tiles' category picker (content.read, not products.read). */
  @Get('category-options')
  @RequirePermissions('content.read')
  async categoryOptions(): Promise<ContentCategoryOption[]> {
    return this.sections.categoryOptions();
  }

  /** The campaigns a spotlight can point at, newest first (content.read). */
  @Get('campaign-options')
  @RequirePermissions('content.read')
  async campaignOptions(): Promise<ContentCampaignOption[]> {
    return this.sections.campaignOptions();
  }

  /** Products matching a title or slug (or, with `ids`, exactly those, in that order), for a product row's picker (content.read, not products.read). */
  @Get('product-options')
  @RequirePermissions('content.read')
  async productOptions(@Query() query: ProductOptionsQueryDto): Promise<ContentProductOption[]> {
    return query.ids ? this.sections.productsByIds(query.ids) : this.sections.productOptions(query.q ?? '');
  }

  @Post()
  @RequirePermissions('content.write')
  async create(@Body() input: CreateSectionDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<AdminSection> {
    return this.sections.create(input, actorOf(user, meta));
  }

  @Put('order')
  @RequirePermissions('content.write')
  async reorder(@Body() input: SectionOrderDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<AdminSection[]> {
    return this.sections.reorder(input.ids, actorOf(user, meta));
  }

  @Post('bulk')
  @RequirePermissions('content.write')
  async bulk(@Body() input: BulkSectionsDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<AdminSection[]> {
    return this.sections.bulk(input.sections, actorOf(user, meta));
  }

  @Patch(':id')
  @RequirePermissions('content.write')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateSectionDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<AdminSection> {
    return this.sections.update(id, input, actorOf(user, meta));
  }

  @Delete(':id')
  @RequirePermissions('content.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<void> {
    await this.sections.remove(id, actorOf(user, meta));
  }
}
