import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { SessionResponse } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import {
  Authenticated,
  CurrentUser,
  RequestMeta,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionsService } from './sessions.service.js';

/** The caller's own devices. Revoking other users' sessions lives under /users/:id/sessions. */
@ApiTags('sessions')
@ApiBearerAuth()
@Controller('sessions')
@Authenticated()
export class SessionsController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List my active sessions' })
  async list(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SessionResponse[]> {
    return this.sessions.listActive(user.id, user.sessionId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke one of my sessions' })
  @ApiNoContentResponse()
  async revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) sessionId: string,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.sessions.revokeOwn(user.id, sessionId);
    await this.audit.recordSafely({
      actorId: user.id,
      action: 'session.revoked',
      entityType: 'session',
      entityId: sessionId,
      after: { userId: user.id },
      ipAddress: meta.ipAddress,
    });
  }
}
