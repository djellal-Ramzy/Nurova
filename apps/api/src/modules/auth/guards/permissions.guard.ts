import {
  ForbiddenException,
  Injectable,
  Logger,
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
import { resolveRouteAccess } from '../../../common/auth/route-access.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { AuditService } from '../../audit/audit.service.js';

const DENIAL_ACTION = 'auth.access_denied';
/** One row per user and route within this window: probing stays visible without flooding the log. */
const DENIAL_DEDUP_MS = 60_000;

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
 * Global guard, runs after AccessTokenGuard. Enforces what each route
 * declares (see route-access.ts) and fails closed: a route that declares
 * nothing, or contradictory markers, is refused rather than left open to
 * every signed-in user. Every refusal for missing permissions is audited.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = resolveRouteAccess(
      this.reflector,
      context.getHandler(),
      context.getClass(),
    );
    // Customer routes are authorised by CustomerAccessTokenGuard.
    if (access.kind === 'public' || access.kind === 'customer') return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (access.kind === 'undeclared' || access.kind === 'conflicting') {
      // A programming error, not a user error: refuse and make it loud.
      this.logger.error(
        `Refused ${routeLabel(request)}: route access is ${access.kind} (needs exactly one of @Public, @RequirePermissions, @Authenticated)`,
      );
      throw new ForbiddenException();
    }

    const { user } = request;
    if (!user) throw new ForbiddenException();
    if (access.kind === 'authenticated') return true;

    const missing = missingPermissions(user, access.required);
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
    const route = routeLabel(request);
    if (await this.deniedRecently(user.id, route)) return;
    await this.audit.recordSafely({
      actorId: user.id,
      action: DENIAL_ACTION,
      entityType: 'route',
      entityId: route,
      after: { missing, sessionId: user.sessionId },
      ipAddress: request.ip ?? null,
    });
  }

  /** On a lookup failure, records again rather than turning the 403 into a 500. */
  private async deniedRecently(userId: string, route: string): Promise<boolean> {
    try {
      const recent = await this.prisma.auditLog.findFirst({
        where: {
          actorId: userId,
          action: DENIAL_ACTION,
          entityId: route,
          createdAt: { gt: new Date(Date.now() - DENIAL_DEDUP_MS) },
        },
        select: { id: true },
      });
      return Boolean(recent);
    } catch (error: unknown) {
      this.logger.error('Access-denial dedup lookup failed', error instanceof Error ? error.stack : String(error));
      return false;
    }
  }
}
