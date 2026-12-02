import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { PaginatedResponse, UserResponse } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import {
  CurrentUser,
  RequestMeta,
  RequirePermissions,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import {
  CreateUserDto,
  ListUsersQueryDto,
  ResetUserPasswordDto,
  UpdateUserDto,
  UpdateUserRoleDto,
  UpdateUserStatusDto,
} from './dto/users.dto.js';
import { UsersService } from './users.service.js';

/** Back-office accounts. There is deliberately no public registration endpoint. */
@ApiTags('users')
@ApiBearerAuth()
@ApiForbiddenResponse({
  description: 'Missing permission or target more privileged than the caller.',
})
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @RequirePermissions('users.write')
  @ApiOperation({ summary: 'Create a back-office user' })
  @ApiConflictResponse({ description: 'E-mail already in use.' })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: CreateUserDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<UserResponse> {
    return this.users.create(actor, input, meta);
  }

  @Get()
  @RequirePermissions('users.read')
  @ApiOperation({ summary: 'List users (paginated, excludes deleted)' })
  async list(
    @Query() query: ListUsersQueryDto,
  ): Promise<PaginatedResponse<UserResponse>> {
    return this.users.list(query);
  }

  @Get(':id')
  @RequirePermissions('users.read')
  @ApiOperation({ summary: 'Get a user' })
  async get(
    @Param('id', new ParseUUIDPipe()) userId: string,
  ): Promise<UserResponse> {
    return this.users.get(userId);
  }

  @Patch(':id')
  @RequirePermissions('users.write')
  @ApiOperation({
    summary: 'Update profile fields (e-mail, name, phone, locale)',
  })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) userId: string,
    @Body() input: UpdateUserDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<UserResponse> {
    return this.users.update(actor, userId, input, meta);
  }

  @Patch(':id/status')
  @RequirePermissions('users.manage_status')
  @ApiOperation({
    summary: 'Activate or deactivate (deactivation revokes all sessions)',
  })
  @ApiConflictResponse({ description: 'Would leave no active owner.' })
  async setStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) userId: string,
    @Body() input: UpdateUserStatusDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<UserResponse> {
    return this.users.setStatus(actor, userId, input.isActive, meta);
  }

  @Patch(':id/role')
  @RequirePermissions('users.assign_role')
  @ApiOperation({
    summary: 'Assign a role (only roles whose permissions you hold)',
  })
  @ApiConflictResponse({ description: 'Would leave no active owner.' })
  async changeRole(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) userId: string,
    @Body() input: UpdateUserRoleDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<UserResponse> {
    return this.users.changeRole(actor, userId, input.roleId, meta);
  }

  @Patch(':id/password')
  @RequirePermissions('users.reset_password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Set a new password for another user (revokes their sessions)',
  })
  @ApiNoContentResponse()
  async resetPassword(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) userId: string,
    @Body() input: ResetUserPasswordDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.users.resetPassword(actor, userId, input.newPassword, meta);
  }

  @Delete(':id/sessions')
  @RequirePermissions('sessions.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke every session of a user' })
  @ApiNoContentResponse()
  async revokeSessions(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) userId: string,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.users.revokeSessions(actor, userId, meta);
  }

  @Delete(':id')
  @RequirePermissions('users.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Soft-delete a user (revokes all sessions)' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'Would leave no active owner.' })
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) userId: string,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.users.softDelete(actor, userId, meta);
  }
}
