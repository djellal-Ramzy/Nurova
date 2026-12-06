import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { PublicHome, PublicPage } from '@nuvora/contracts';
import { Public } from '../../common/auth/decorators.js';
import { PUBLIC_CACHE_CONTROL } from '../catalog-public/localize.js';
import { LocaleQuery } from '../catalog-public/public-query.dto.js';
import { PagesService } from './pages.service.js';
import { PublicHomeService } from './public-home.service.js';

/** Published store content: anyone may read it. */
@ApiTags('content (public)')
@Controller('content')
export class PublicContentController {
  constructor(
    private readonly pages: PagesService,
    private readonly homeSections: PublicHomeService,
  ) {}

  @Get('pages/:key/public')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async page(@Param('key') key: string, @Query() query: LocaleQuery): Promise<PublicPage> {
    return this.pages.publicPage(key, query.locale ?? 'ar');
  }

  @Get('home')
  @Public()
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async home(@Query() query: LocaleQuery): Promise<PublicHome> {
    return this.homeSections.home(query.locale ?? 'ar');
  }
}
