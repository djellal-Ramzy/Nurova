import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import type { CampaignDetail, CampaignListItem, CouponView, DiscountDetail, DiscountListItem, DiscountOrderRow, DiscountsPage, MediaSignature } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { AttachMediaDto } from '../catalog-admin/media/product-media.dto.js';
import { CampaignBannerService } from './campaign-banner.service.js';
import { DiscountListQuery, DiscountOrdersQuery } from './discounts-admin.dto.js';
import { DiscountsAdminService, type Actor } from './discounts-admin.service.js';

const FIRST_PAGE = 1;
const BODY_DOC = { description: 'A basket discount ({ kind: "basket", … }) or a campaign ({ kind: "campaign", … }); validated by the shared schemas of @nuvora/validation.' };

const actorOf = (user: AuthenticatedUser, meta: RequestMetadata): Actor => ({ actorId: user.id, ipAddress: meta.ipAddress });

/**
 * Discounts, codes and seasonal campaigns in the back office (spec §7–8):
 * discounts.read to look, discounts.write to change. Bodies are checked by
 * the zod schemas shared with the admin forms.
 */
@ApiTags('discounts (back office)')
@ApiBearerAuth()
@Controller('discounts')
export class DiscountsAdminController {
  constructor(
    private readonly discounts: DiscountsAdminService,
    private readonly banners: CampaignBannerService,
  ) {}

  @Get()
  @RequirePermissions('discounts.read')
  async list(@Query() query: DiscountListQuery): Promise<DiscountsPage<DiscountListItem | CampaignListItem>> {
    return this.discounts.list({ kind: query.kind ?? 'basket', status: query.status, method: query.method, q: query.q, page: query.page ?? FIRST_PAGE });
  }

  /** Signed parameters for one banner upload (503 when media storage is not configured). */
  @Post('media/signatures')
  @RequirePermissions('discounts.write')
  async sign(@CurrentUser() user: AuthenticatedUser): Promise<MediaSignature> {
    return this.banners.sign(user.id);
  }

  @Get(':id')
  @RequirePermissions('discounts.read')
  async detail(@Param('id', ParseUUIDPipe) id: string): Promise<DiscountDetail | CampaignDetail> {
    return this.discounts.detail(id);
  }

  @Post()
  @RequirePermissions('discounts.write')
  @ApiBody(BODY_DOC)
  async create(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<DiscountDetail | CampaignDetail> {
    return this.discounts.create(body, actorOf(user, meta));
  }

  @Patch(':id')
  @RequirePermissions('discounts.write')
  @ApiBody(BODY_DOC)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<DiscountDetail | CampaignDetail> {
    return this.discounts.update(id, body, actorOf(user, meta));
  }

  @Delete(':id')
  @RequirePermissions('discounts.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<void> {
    await this.discounts.remove(id, actorOf(user, meta));
  }

  @Post(':id/codes')
  @RequirePermissions('discounts.write')
  @ApiBody({ description: 'couponInputSchema: code (omit to generate), source, usageLimit, expiresAt' })
  async addCode(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<CouponView> {
    return this.discounts.addCode(id, body, actorOf(user, meta));
  }

  @Patch(':id/codes/:codeId')
  @RequirePermissions('discounts.write')
  @ApiBody({ description: 'couponUpdateSchema: isActive, source, usageLimit, expiresAt' })
  async updateCode(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('codeId', ParseUUIDPipe) codeId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CouponView> {
    return this.discounts.updateCode(id, codeId, body, actorOf(user, meta));
  }

  @Get(':id/orders')
  @RequirePermissions('discounts.read')
  async orders(@Param('id', ParseUUIDPipe) id: string, @Query() query: DiscountOrdersQuery): Promise<DiscountsPage<DiscountOrderRow>> {
    return this.discounts.orders(id, query.page ?? FIRST_PAGE);
  }

  @Put(':id/banner')
  @RequirePermissions('discounts.write')
  async setBanner(@Param('id', ParseUUIDPipe) id: string, @Body() input: AttachMediaDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<CampaignDetail> {
    return this.banners.set(id, input.publicId, actorOf(user, meta));
  }

  @Delete(':id/banner')
  @RequirePermissions('discounts.write')
  async clearBanner(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<CampaignDetail> {
    return this.banners.clear(id, actorOf(user, meta));
  }
}
