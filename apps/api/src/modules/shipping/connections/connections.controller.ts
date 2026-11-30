import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ShippingConnectionView, ShippingProviderItem, ShippingWebhookUrl } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../../common/auth/decorators.js';
import { CreateShippingConnectionDto, RotateShippingCredentialsDto, UpdateShippingConnectionDto } from './connections.dto.js';
import { ShippingConnectionsService, type ConnectionActor } from './connections.service.js';

const actorOf = (user: AuthenticatedUser, meta: RequestMetadata): ConnectionActor => ({ id: user.id, permissions: user.permissions, ipAddress: meta.ipAddress });

/**
 * Settings → Shipping Providers. Reading: shipping.read. Changes:
 * shipping.manage. Credentials (API connections, rotation, disconnecting
 * them) also need integrations.manage, checked by the service.
 */
@ApiTags('shipping')
@ApiBearerAuth()
@Controller('shipping')
export class ShippingConnectionsController {
  constructor(private readonly connections: ShippingConnectionsService) {}

  @Get('providers')
  @RequirePermissions('shipping.read')
  async providers(): Promise<ShippingProviderItem[]> {
    return this.connections.providers();
  }

  @Get('connections')
  @RequirePermissions('shipping.read')
  async list(@CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingConnectionView[]> {
    return this.connections.list(actorOf(user, meta));
  }

  @Get('connections/:id')
  @RequirePermissions('shipping.read')
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingConnectionView> {
    return this.connections.get(id, actorOf(user, meta));
  }

  @Post('connections')
  @RequirePermissions('shipping.manage')
  async create(@Body() input: CreateShippingConnectionDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingConnectionView> {
    return this.connections.create(input, actorOf(user, meta));
  }

  @Patch('connections/:id')
  @RequirePermissions('shipping.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateShippingConnectionDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ShippingConnectionView> {
    return this.connections.update(id, input, actorOf(user, meta));
  }

  @Post('connections/:id/test')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shipping.manage')
  async test(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingConnectionView> {
    return this.connections.test(id, actorOf(user, meta));
  }

  @Post('connections/:id/rotate-credentials')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shipping.manage')
  async rotate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: RotateShippingCredentialsDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ShippingConnectionView> {
    return this.connections.rotateCredentials(id, input.credentials, actorOf(user, meta));
  }

  @Post('connections/:id/default')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shipping.manage')
  async setDefault(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingConnectionView> {
    return this.connections.setDefault(id, actorOf(user, meta));
  }

  @Post('connections/:id/disconnect')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shipping.manage')
  async disconnect(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingConnectionView> {
    return this.connections.disconnect(id, actorOf(user, meta));
  }

  /** For providers without webhook signatures: a secret URL, shown once. Needs integrations.manage too. */
  @Post('connections/:id/webhook-token')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shipping.manage')
  async issueWebhookToken(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingWebhookUrl> {
    return this.connections.issueWebhookToken(id, actorOf(user, meta));
  }
}
