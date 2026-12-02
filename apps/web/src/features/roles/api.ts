import type {
  PermissionResponse,
  RoleResponse,
  UpdateRolePermissionsRequest,
} from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** Client for apps/api/src/modules/roles (roles + permission catalog). */
export const rolesApi = {
  list: (): Promise<RoleResponse[]> => authorizedRequest('/roles'),
  permissions: (): Promise<PermissionResponse[]> => authorizedRequest('/permissions'),
  updatePermissions: (roleId: string, change: UpdateRolePermissionsRequest): Promise<RoleResponse> =>
    authorizedRequest(`/roles/${roleId}/permissions`, { method: 'PATCH', body: change }),
};

export const rolesKeys = {
  all: ['roles'] as const,
  permissions: ['permissions'] as const,
};
