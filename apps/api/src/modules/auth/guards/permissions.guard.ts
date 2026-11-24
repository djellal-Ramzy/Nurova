import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@nuvora/contracts';
import { missingPermissions } from '../../../common/auth/access-policy.js';
import type { AuthenticatedRequest } from '../../../common/auth/authenticated-user.js';
import {
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../../../common/auth/decorators.js';

/**
 * Global guard, runs after AccessTokenGuard. Enforces @RequirePermissions
 * declared on the controller and/or the handler (both must be satisfied).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (
      this.reflector.getAllAndOverride<boolean | undefined>(
        IS_PUBLIC_KEY,
        targets,
      )
    )
      return true;

    const required = this.reflector.getAllAndMerge<PermissionKey[]>(
      REQUIRED_PERMISSIONS_KEY,
      targets,
    );
    if (!required.length) return true;

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw new ForbiddenException();

    const missing = missingPermissions(user, required);
    if (missing.length) {
      throw new ForbiddenException(
        `Missing permission(s): ${missing.join(', ')}`,
      );
    }
    return true;
  }
}
