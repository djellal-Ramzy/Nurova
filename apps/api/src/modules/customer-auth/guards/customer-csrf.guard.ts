import { ForbiddenException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { CustomerAuthCookies } from '../customer-auth-cookies.js';

/** Double-submit check for the customer endpoints authenticated by the refresh cookie. */
@Injectable()
export class CustomerCsrfGuard implements CanActivate {
  constructor(private readonly cookies: CustomerAuthCookies) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.cookies.hasValidCsrfToken(request)) throw new ForbiddenException('Missing or invalid CSRF token');
    return true;
  }
}
