import type { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@nuvora/contracts';
import { AUTHENTICATED_KEY, CUSTOMER_AUTHENTICATED_KEY, IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from './decorators.js';

/**
 * What a route declares about who may call it. Exactly one of @Public(),
 * @RequirePermissions() (class and/or method level), @Authenticated() (any
 * staff member) or @CustomerAuthenticated() (a storefront customer) is
 * valid; anything else is refused at runtime by PermissionsGuard and caught
 * earlier by route-access.spec.ts.
 */
export type RouteAccess =
  | { kind: 'public' }
  | { kind: 'permissions'; required: PermissionKey[] }
  | { kind: 'authenticated' }
  | { kind: 'customer' }
  | { kind: 'undeclared' }
  | { kind: 'conflicting' };

export const resolveRouteAccess = (
  reflector: Reflector,
  handler: object,
  controller: object,
): RouteAccess => {
  // Reflector's typings expect Function | Type; route handlers and controller classes are both functions.
  const targets = [handler, controller] as Array<() => void>;
  const isPublic = reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets) === true;
  const required = reflector.getAllAndMerge<PermissionKey[]>(REQUIRED_PERMISSIONS_KEY, targets);
  const isAuthenticated = reflector.getAllAndOverride<boolean | undefined>(AUTHENTICATED_KEY, targets) === true;

  const isCustomer = reflector.getAllAndOverride<boolean | undefined>(CUSTOMER_AUTHENTICATED_KEY, targets) === true;

  const declared = [isPublic, Boolean(required.length), isAuthenticated, isCustomer].filter(Boolean).length;
  if (declared > 1) return { kind: 'conflicting' };
  if (isPublic) return { kind: 'public' };
  if (required.length) return { kind: 'permissions', required };
  if (isAuthenticated) return { kind: 'authenticated' };
  if (isCustomer) return { kind: 'customer' };
  return { kind: 'undeclared' };
};
