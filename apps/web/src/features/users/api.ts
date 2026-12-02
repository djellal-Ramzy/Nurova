import type { PaginatedResponse, UserResponse } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/**
 * Client for apps/api/src/modules/users. Request shapes mirror
 * apps/api/src/modules/users/dto/users.dto.ts, which is the source of truth
 * (validation, locales, page-size limits).
 */

export const USER_LOCALES = ['fr', 'ar'] as const;
export type UserLocale = (typeof USER_LOCALES)[number];

export const DEFAULT_USERS_PAGE_SIZE = 20;

export type ListUsersQuery = {
  page: number;
  pageSize: number;
  search?: string;
  roleId?: string;
  isActive?: boolean;
};

export type CreateUserRequest = {
  email: string;
  fullName: string;
  roleId: string;
  password: string;
  phone?: string;
  locale?: UserLocale;
};

export type UpdateUserRequest = {
  email?: string;
  fullName?: string;
  /** null clears the phone number. */
  phone?: string | null;
  locale?: UserLocale;
};

export const usersApi = {
  list: (query: ListUsersQuery, signal?: AbortSignal): Promise<PaginatedResponse<UserResponse>> =>
    authorizedRequest('/users', { query, signal }),
  get: (userId: string): Promise<UserResponse> => authorizedRequest(`/users/${userId}`),
  create: (input: CreateUserRequest): Promise<UserResponse> =>
    authorizedRequest('/users', { method: 'POST', body: input }),
  update: (userId: string, input: UpdateUserRequest): Promise<UserResponse> =>
    authorizedRequest(`/users/${userId}`, { method: 'PATCH', body: input }),
  setStatus: (userId: string, isActive: boolean): Promise<UserResponse> =>
    authorizedRequest(`/users/${userId}/status`, { method: 'PATCH', body: { isActive } }),
  changeRole: (userId: string, roleId: string): Promise<UserResponse> =>
    authorizedRequest(`/users/${userId}/role`, { method: 'PATCH', body: { roleId } }),
  resetPassword: (userId: string, newPassword: string): Promise<void> =>
    authorizedRequest(`/users/${userId}/password`, { method: 'PATCH', body: { newPassword } }),
  revokeSessions: (userId: string): Promise<void> =>
    authorizedRequest(`/users/${userId}/sessions`, { method: 'DELETE' }),
  remove: (userId: string): Promise<void> => authorizedRequest(`/users/${userId}`, { method: 'DELETE' }),
};

export const usersKeys = {
  all: ['users'] as const,
  list: (query: ListUsersQuery) => ['users', 'list', query] as const,
};
