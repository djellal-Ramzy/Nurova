import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../../../common/auth/authenticated-user.js';
import { resolveRouteAccess } from '../../../common/auth/route-access.js';
import { AccessTokenService } from '../access-token.service.js';
import { AuthenticatedUserLoader } from '../authenticated-user.loader.js';

const BEARER_PREFIX = 'Bearer ';

/**
 * Global guard: every staff route requires a valid *staff* access token.
 * @Public() routes and customer routes (@CustomerAuthenticated, checked by
 * CustomerAccessTokenGuard) are skipped. The token alone is not trusted: its
 * session must still be live and its user active.
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly users: AuthenticatedUserLoader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { kind } = resolveRouteAccess(this.reflector, context.getHandler(), context.getClass());
    if (kind === 'public' || kind === 'customer') return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.get('authorization');
    const token = header?.startsWith(BEARER_PREFIX)
      ? header.slice(BEARER_PREFIX.length)
      : null;
    if (!token) throw new UnauthorizedException('Authentication required');

    const claims = await this.tokens.verify(token);
    const user = claims ? await this.users.load(claims.sid, claims.sub) : null;
    if (!user)
      throw new UnauthorizedException('Invalid or expired access token');

    request.user = user;
    return true;
  }
}
