import type { PermissionKey } from './access-control.js';

export type RoleSummary = {
  id: string;
  key: string;
  name: string;
};

/** Back-office user as exposed by the API. Never carries credentials. */
export type UserResponse = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  locale: string;
  isActive: boolean;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  role: RoleSummary;
};

export type CurrentUserResponse = UserResponse & {
  permissions: PermissionKey[];
  sessionId: string;
};

export type LoginRequest = {
  email: string;
  password: string;
};

/**
 * Body of a successful login or refresh. The refresh token is never in the
 * body: it travels only in an HttpOnly cookie scoped to /api/auth.
 */
export type AccessTokenResponse = {
  accessToken: string;
  tokenType: 'Bearer';
  /** Lifetime of the access token, in seconds. */
  expiresIn: number;
  user: CurrentUserResponse;
};

export type ChangePasswordRequest = {
  currentPassword: string;
  newPassword: string;
};

export type SessionResponse = {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  current: boolean;
};

export type RoleResponse = RoleSummary & {
  isSystem: boolean;
  /** True for the owner role: its permissions cannot be edited. */
  isProtected: boolean;
  permissions: PermissionKey[];
  userCount: number;
  createdAt: string;
  updatedAt: string;
};

export type PermissionResponse = {
  id: string;
  key: PermissionKey;
  group: string;
  description: string;
};

export type UpdateRolePermissionsRequest = {
  grant?: PermissionKey[];
  revoke?: PermissionKey[];
};

/** Names of the cookies and header used by the browser auth flow. */
export const AUTH_CSRF_HEADER = 'x-csrf-token';

export type PaginationMeta = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

export type PaginatedResponse<TItem> = {
  items: TItem[];
  meta: PaginationMeta;
};
