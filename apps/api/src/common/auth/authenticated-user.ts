import type { PermissionKey, RoleSummary } from '@nuvora/contracts';
import type { Request } from 'express';

/**
 * The caller of a protected route, rebuilt from the database on every
 * request: role and permission changes apply immediately, without a new login.
 */
export type AuthenticatedUser = {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly sessionId: string;
  readonly role: RoleSummary;
  readonly isOwner: boolean;
  readonly permissions: ReadonlySet<PermissionKey>;
};

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };
