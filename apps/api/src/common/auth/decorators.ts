import {
  createParamDecorator,
  SetMetadata,
  UnauthorizedException,
  type CustomDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { PermissionKey } from '@nuvora/contracts';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from './authenticated-user.js';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const REQUIRED_PERMISSIONS_KEY = 'auth:requiredPermissions';

/** Opts a route out of the global access-token guard. */
export const Public = (): CustomDecorator<string> =>
  SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Requires the caller to hold *every* listed permission. Class-level and
 * method-level requirements are combined.
 *
 * @example @RequirePermissions('users.write')
 */
export const RequirePermissions = (
  ...permissions: [PermissionKey, ...PermissionKey[]]
): CustomDecorator<string> =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw new UnauthorizedException();
    return user;
  },
);

export type RequestMetadata = {
  ipAddress: string | null;
  userAgent: string | null;
};

/** Client IP (honours the Express "trust proxy" setting) and user agent. */
export const RequestMeta = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestMetadata => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return {
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    };
  },
);
