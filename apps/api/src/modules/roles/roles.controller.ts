import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PermissionResponse, RoleResponse } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import {
  CurrentUser,
  RequestMeta,
  RequirePermissions,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import { UpdateRolePermissionsDto } from './dto/update-role-permissions.dto.js';
import { RolesService } from './roles.service.js';

@ApiTags('roles')
@ApiBearerAuth()
@Controller('roles')
@RequirePermissions('roles.read')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @ApiOperation({ summary: 'List roles with their permissions' })
  async list(): Promise<RoleResponse[]> {
    return this.roles.list();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Role details' })
  async get(
    @Param('id', new ParseUUIDPipe()) roleId: string,
  ): Promise<RoleResponse> {
    return this.roles.get(roleId);
  }

  @Patch(':id/permissions')
  @RequirePermissions('roles.manage')
  @ApiOperation({
    summary: 'Grant and/or revoke permissions on a role',
    description:
      'The owner role and your own role cannot be edited; you can only grant permissions you hold.',
  })
  async updatePermissions(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) roleId: string,
    @Body() change: UpdateRolePermissionsDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<RoleResponse> {
    return this.roles.updatePermissions(actor, roleId, change, meta);
  }
}

@ApiTags('roles')
@ApiBearerAuth()
@Controller('permissions')
@RequirePermissions('roles.read')
export class PermissionsController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @ApiOperation({ summary: 'List every available permission' })
  async list(): Promise<PermissionResponse[]> {
    return this.roles.listPermissions();
  }
}
