import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ConfirmationQueueItem, RecordCallResult } from '@nuvora/contracts';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { AddOrderNoteDto, RecordCallDto } from './confirmation.dto.js';
import { ConfirmationQueueService, type Agent } from './confirmation-queue.service.js';

const agentOf = (user: AuthenticatedUser, meta: RequestMetadata): Agent => ({ id: user.id, permissions: user.permissions, ipAddress: meta.ipAddress });

/** Staff confirmation by phone (spec §7.1): the call queue, call outcomes and order notes. */
@ApiTags('orders (staff)')
@ApiBearerAuth()
@Controller('orders')
export class ConfirmationController {
  constructor(private readonly queue: ConfirmationQueueService) {}

  /** The next order to call, locked for this agent; 204 when the queue is empty. */
  @Get('confirmation-queue/next')
  @RequirePermissions('orders.confirm')
  async next(@CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata, @Res({ passthrough: true }) response: Response): Promise<ConfirmationQueueItem | undefined> {
    const item = await this.queue.next(agentOf(user, meta));
    if (!item) response.status(HttpStatus.NO_CONTENT);
    return item ?? undefined;
  }

  @Post(':id/confirmation-queue/release')
  @RequirePermissions('orders.confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  async release(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<void> {
    await this.queue.release(id, agentOf(user, meta));
  }

  @Post(':id/calls')
  @RequirePermissions('orders.confirm')
  @HttpCode(HttpStatus.OK)
  async recordCall(@Param('id', ParseUUIDPipe) id: string, @Body() input: RecordCallDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<RecordCallResult> {
    return this.queue.recordCall(id, agentOf(user, meta), input);
  }

  @Post(':id/notes')
  @RequirePermissions('orders.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async addNote(@Param('id', ParseUUIDPipe) id: string, @Body() input: AddOrderNoteDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<void> {
    await this.queue.addNote(id, agentOf(user, meta), input.body);
  }
}
