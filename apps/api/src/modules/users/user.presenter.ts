import type { UserResponse } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';

/**
 * The only projection of `users` that may leave the API. Credential columns
 * (password_hash, totp_secret) are never selected, so they cannot leak
 * through a forgotten serializer.
 */
export const USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  locale: true,
  isActive: true,
  totpEnabled: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, key: true, name: true } },
} as const satisfies Prisma.UserSelect;

export type UserPublicRecord = Prisma.UserGetPayload<{
  select: typeof USER_PUBLIC_SELECT;
}>;

export const toUserResponse = (user: UserPublicRecord): UserResponse => ({
  id: user.id,
  email: user.email,
  fullName: user.fullName,
  phone: user.phone,
  locale: user.locale,
  isActive: user.isActive,
  totpEnabled: user.totpEnabled,
  lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  createdAt: user.createdAt.toISOString(),
  updatedAt: user.updatedAt.toISOString(),
  role: user.role,
});
