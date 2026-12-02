import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AdminPage, AdminPageSummary } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { SavePageDto } from './pages.dto.js';
import { PagesService } from './pages.service.js';

/** The static pages in the back office: content.read to look, content.write to change. */
@ApiTags('content pages (back office)')
@ApiBearerAuth()
@Controller('content/pages')
export class PagesController {
  constructor(private readonly pages: PagesService) {}

  @Get()
  @RequirePermissions('content.read')
  async list(): Promise<AdminPageSummary[]> {
    return this.pages.list();
  }

  @Get(':key')
  @RequirePermissions('content.read')
  async get(@Param('key') key: string): Promise<AdminPage> {
    return this.pages.get(key);
  }

  @Put(':key')
  @RequirePermissions('content.write')
  async save(
    @Param('key') key: string,
    @Body() input: SavePageDto,
    @CurrentUser() actor: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<AdminPage> {
    return this.pages.save(key, input, { actorId: actor.id, ipAddress: meta.ipAddress });
  }
}
