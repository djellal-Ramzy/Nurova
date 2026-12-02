import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ALL_PERMISSION_KEYS,
  type PermissionKey,
  type UpdateRolePermissionsRequest,
} from '@nuvora/contracts';
import { ArrayMaxSize, IsArray, IsIn, IsOptional } from 'class-validator';

const MAX_KEYS_PER_CHANGE = ALL_PERMISSION_KEYS.length;

export class UpdateRolePermissionsDto implements UpdateRolePermissionsRequest {
  @ApiPropertyOptional({
    enum: ALL_PERMISSION_KEYS,
    isArray: true,
    example: ['orders.export'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_KEYS_PER_CHANGE)
  @IsIn(ALL_PERMISSION_KEYS, { each: true })
  grant?: PermissionKey[];

  @ApiPropertyOptional({
    enum: ALL_PERMISSION_KEYS,
    isArray: true,
    example: ['orders.cancel'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_KEYS_PER_CHANGE)
  @IsIn(ALL_PERMISSION_KEYS, { each: true })
  revoke?: PermissionKey[];
}
