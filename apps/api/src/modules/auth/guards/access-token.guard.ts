import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../../../common/auth/authenticated-user.js';
import { IS_PUBLIC_KEY } from '../../../common/auth/decorators.js';
import { AccessTokenService } from '../access-token.service.js';
import { AuthenticatedUserLoader } from '../authenticated-user.loader.js';

const BEARER_PREFIX = 'Bearer ';

/**
 * Global guard: every route requires a valid access token unless marked
 * @Public(). The token alone is not trusted: its session must still be live
 * and its user active.
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly users: AuthenticatedUserLoader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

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
