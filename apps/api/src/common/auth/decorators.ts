import {
  createParamDecorator,
  SetMetadata,
  UnauthorizedException,
  type CustomDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { PermissionKey } from '@nuvora/contracts';
import type { AuthenticatedCustomer, CustomerRequest } from './authenticated-customer.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from './authenticated-user.js';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const REQUIRED_PERMISSIONS_KEY = 'auth:requiredPermissions';
export const AUTHENTICATED_KEY = 'auth:authenticatedOnly';
export const AUTH_RATE_LIMITED_KEY = 'auth:rateLimited';
export const CUSTOMER_AUTHENTICATED_KEY = 'auth:customerOnly';
export const ALLOW_DURING_ONBOARDING_KEY = 'auth:allowDuringOnboarding';

/** Opts a route out of the global access-token guard. */
export const Public = (): CustomDecorator<string> =>
  SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Any signed-in back-office user, no specific permission: for routes about the
 * caller's own account (profile, password, sessions). Every route must carry
 * this, @Public() or @RequirePermissions(); route-access.spec.ts enforces it.
 */
export const Authenticated = (): CustomDecorator<string> =>
  SetMetadata(AUTHENTICATED_KEY, true);

/**
 * A signed-in *customer* (storefront account), never staff. Exclusive with
 * the other markers; the customer guard handles it, the staff guards skip it.
 */
export const CustomerAuthenticated = (): CustomDecorator<string> =>
  SetMetadata(CUSTOMER_AUTHENTICATED_KEY, true);

/**
 * A customer route reachable before the welcome screen (terms) is completed.
 * Every other customer route answers 403 onboarding_required until then.
 */
export const AllowDuringOnboarding = (): CustomDecorator<string> =>
  SetMetadata(ALLOW_DURING_ONBOARDING_KEY, true);

/** Applies the strict per-IP sign-in limit (AUTH_RATE_LIMIT_PER_MINUTE) on top of the global one. */
export const AuthRateLimited = (): CustomDecorator<string> =>
  SetMetadata(AUTH_RATE_LIMITED_KEY, true);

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

export const CurrentCustomer = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedCustomer => {
    const { customer } = context.switchToHttp().getRequest<CustomerRequest>();
    if (!customer) throw new UnauthorizedException();
    return customer;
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
