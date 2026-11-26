import { ForbiddenException, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { CustomerRequest } from '../../../common/auth/authenticated-customer.js';
import { ALLOW_DURING_ONBOARDING_KEY } from '../../../common/auth/decorators.js';
import { resolveRouteAccess } from '../../../common/auth/route-access.js';
import { CustomerIdentityService } from '../customer-identity.service.js';

/**
 * Global guard for @CustomerAuthenticated() routes; every other route is
 * left to the staff guards. Requires a customer access token whose session
 * is live and whose account is active, verified and not deleted.
 */
@Injectable()
export class CustomerAccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identity: CustomerIdentityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (resolveRouteAccess(this.reflector, context.getHandler(), context.getClass()).kind !== 'customer') return true;

    const request = context.switchToHttp().getRequest<CustomerRequest>();
    const header = request.get('authorization');
    if (!header) throw new UnauthorizedException('Authentication required');
    const customer = await this.identity.fromAuthorization(header);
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
}
