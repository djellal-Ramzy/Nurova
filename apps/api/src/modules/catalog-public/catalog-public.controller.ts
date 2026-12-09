import { Controller, Get, Header, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { PublicCampaign, PublicCategoryNode, PublicCategoryPage, PublicFacets, PublicProductDetail, PublicProductsPage } from '@nuvora/contracts';
import { Public } from '../../common/auth/decorators.js';
import { PUBLIC_CACHE_CONTROL } from './localize.js';
import { PublicCampaignsService } from './public-campaigns.service.js';
import { PublicCategoriesService } from './public-categories.service.js';
import { PublicFacetsService } from './public-facets.service.js';
import { PublicProductsService } from './public-products.service.js';
import { LocaleQuery, PublicFilterQuery, PublicProductsQuery } from './public-query.dto.js';

/** The storefront catalogue: anyone may read it; only published products and public fields. */
@ApiTags('catalogue (public)')
@Controller('catalog')
export class CatalogPublicController {
  constructor(
    private readonly products: PublicProductsService,
    private readonly categories: PublicCategoriesService,
    private readonly campaigns: PublicCampaignsService,
    private readonly facetCounts: PublicFacetsService,
  ) {}

  @Get('products')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async list(@Query() query: PublicProductsQuery): Promise<PublicProductsPage> {
    return this.products.list(query);
  }

  /** For the product list's filters, how many products each filter choice would leave (sort, page and ids are refused). */
  @Get('facets')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async facets(@Query() query: PublicFilterQuery): Promise<PublicFacets> {
    return this.facetCounts.facets(query);
  }

  /** Any language's slug; `canonicalSlug` says where the page lives in the requested language. */
  @Get('products/:slug')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async detail(@Param('slug') slug: string, @Query() query: LocaleQuery): Promise<PublicProductDetail> {
    return this.products.detail(slug, query.locale ?? 'ar');
  }

  @Get('categories')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async tree(@Query() query: LocaleQuery): Promise<PublicCategoryNode[]> {
    return this.categories.tree(query.locale ?? 'ar');
  }

  @Get('categories/:slug')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async category(@Param('slug') slug: string, @Query() query: LocaleQuery): Promise<PublicCategoryPage> {
    return this.categories.page(slug, query.locale ?? 'ar');
  }

  /** A live seasonal campaign; 404 when unknown, not started, ended or stopped, so search engines drop its page. */
  @Get('campaigns/:slug')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async campaign(@Param('slug') slug: string, @Query() query: LocaleQuery): Promise<PublicCampaign> {
    const campaign = await this.campaigns.page(slug, query.locale ?? 'ar');
    if (!campaign) throw new NotFoundException('Campaign not found');
    return campaign;
  }
}
