import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@nuvora/contracts';
import { missingPermissions } from '../../../common/auth/access-policy.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../../../common/auth/authenticated-user.js';
import {
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../../../common/auth/decorators.js';
import { AuditService } from '../../audit/audit.service.js';

/**
 * "GET /api/users/:id": the route pattern, not the concrete URL, so denials
 * group per route and no id or query string ends up in the audit log.
 */
const routeLabel = (request: AuthenticatedRequest): string => {
  const route: unknown = request.route;
  const pattern =
    typeof route === 'object' &&
    route !== null &&
    'path' in route &&
    typeof route.path === 'string'
      ? route.path
      : request.path;
  return `${request.method} ${pattern}`;
};

/**
 * Global guard, runs after AccessTokenGuard. Enforces @RequirePermissions
 * declared on the controller and/or the handler (both must be satisfied).
 * Every refusal is audited, so privilege probing leaves a trace.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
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

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const { user } = request;
    if (!user) throw new ForbiddenException();

    const missing = missingPermissions(user, required);
    if (missing.length) {
      await this.recordDenial(user, request, missing);
      throw new ForbiddenException(
        `Missing permission(s): ${missing.join(', ')}`,
      );
    }
    return true;
  }

  /** Never blocks the response: the 403 stands even if the audit insert fails. */
  private async recordDenial(
    user: AuthenticatedUser,
    request: AuthenticatedRequest,
    missing: readonly PermissionKey[],
  ): Promise<void> {
    await this.audit.recordSafely({
      actorId: user.id,
      action: 'auth.access_denied',
      entityType: 'route',
      entityId: routeLabel(request),
      after: { missing, sessionId: user.sessionId },
      ipAddress: request.ip ?? null,
    });
  }
}
