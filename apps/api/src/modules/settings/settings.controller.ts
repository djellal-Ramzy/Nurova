import { Body, Controller, Get, NotFoundException, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { isSettingsNamespace, type SettingsNamespace, type SettingsResponse } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { SettingsService } from './settings.service.js';

const namespaceOf = (value: string): SettingsNamespace => {
  if (!isSettingsNamespace(value)) throw new NotFoundException({ message: 'Unknown settings group', code: 'unknown_settings_namespace' });
  return value;
};

/** Store settings (confirmation, phone verification, auto-confirmation, shipping, privacy, messages). */
@ApiTags('settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequirePermissions('settings.read')
  async list(): Promise<SettingsResponse[]> {
    return this.settings.list();
  }

  @Get(':namespace')
  @RequirePermissions('settings.read')
  async view(@Param('namespace') namespace: string): Promise<SettingsResponse> {
    return this.settings.view(namespaceOf(namespace));
  }

  /** Any subset of the group's fields; the others keep their values. */
  @Put(':namespace')
  @RequirePermissions('settings.write')
  async update(
    @Param('namespace') namespace: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() actor: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<SettingsResponse> {
    return this.settings.update(namespaceOf(namespace), body, { actorId: actor.id, ipAddress: meta.ipAddress });
  }
}
