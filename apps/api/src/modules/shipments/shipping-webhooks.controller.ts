import { Controller, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/auth/decorators.js';
import type { RawWebhookRequest } from '../shipping/core/provider-adapter.js';
import { ShippingWebhooksService } from './shipping-webhooks.service.js';

/** Where the raw-body parser applies (configureApp): the signature is computed on the exact bytes. */
export const WEBHOOK_PATH_PREFIX = '/api/webhooks/';

const rawRequestOf = (request: Request): RawWebhookRequest => ({
  method: request.method,
  headers: Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : value])),
  rawBody: Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0),
  query: Object.fromEntries(Object.entries(request.query).map(([name, value]) => [name, typeof value === 'string' ? value : undefined])),
});

/**
 * Carrier webhooks (spec §8.9): public, verified per provider by its
 * adapter, one URL per connection; `/:token` for providers without a
 * signature of their own.
 */
@Controller('webhooks/shipping')
export class ShippingWebhooksController {
  constructor(private readonly webhooks: ShippingWebhooksService) {}

  @Post(':connectionId')
  @Public()
  async receive(@Param('connectionId', ParseUUIDPipe) connectionId: string, @Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<unknown> {
    const reply = await this.webhooks.receive(connectionId, null, rawRequestOf(request));
    response.status(reply.status);
    return reply.body;
  }

  @Post(':connectionId/:token')
  @Public()
  async receiveWithToken(
    @Param('connectionId', ParseUUIDPipe) connectionId: string,
    @Param('token') token: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const reply = await this.webhooks.receive(connectionId, token, rawRequestOf(request));
    response.status(reply.status);
    return reply.body;
  }
}
