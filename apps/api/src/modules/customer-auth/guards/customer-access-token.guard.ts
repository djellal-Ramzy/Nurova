import { ForbiddenException, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedCustomer, CustomerRequest } from '../../../common/auth/authenticated-customer.js';
import { ALLOW_DURING_ONBOARDING_KEY } from '../../../common/auth/decorators.js';
import { resolveRouteAccess } from '../../../common/auth/route-access.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { CustomerAccessTokenService } from '../customer-access-token.service.js';

const BEARER_PREFIX = 'Bearer ';

/**
 * Global guard for @CustomerAuthenticated() routes; every other route is
 * left to the staff guards. Requires a customer access token whose session
 * is live and whose account is active, verified and not deleted.
 */
@Injectable()
export class CustomerAccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: CustomerAccessTokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (resolveRouteAccess(this.reflector, context.getHandler(), context.getClass()).kind !== 'customer') return true;

    const request = context.switchToHttp().getRequest<CustomerRequest>();
    const header = request.get('authorization');
    const token = header?.startsWith(BEARER_PREFIX) ? header.slice(BEARER_PREFIX.length) : null;
    if (!token) throw new UnauthorizedException('Authentication required');

    const claims = await this.tokens.verify(token);
    const customer = claims ? await this.load(claims.sid, claims.sub) : null;
    if (!customer) throw new UnauthorizedException('Invalid or expired access token');
    request.customer = customer;
    if (!customer.onboardingComplete && !this.allowedDuringOnboarding(context)) {
      throw new ForbiddenException({ message: 'Accept the terms to continue.', code: 'onboarding_required' });
    }
    return true;
  }

  private allowedDuringOnboarding(context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_DURING_ONBOARDING_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }

  private async load(sessionId: string, accountId: string): Promise<AuthenticatedCustomer | null> {
    const session = await this.prisma.customerSession.findFirst({
      where: {
        id: sessionId,
        customerAccountId: accountId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        customerAccount: { isActive: true, deletedAt: null, emailVerifiedAt: { not: null } },
      },
      select: { customerAccount: { select: { id: true, email: true, onboardingCompletedAt: true } } },
    });
    if (!session) return null;
    const account = session.customerAccount;
    return { id: account.id, email: account.email, sessionId, onboardingComplete: account.onboardingCompletedAt !== null };
  }
}
