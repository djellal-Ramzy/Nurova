import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthCookies } from '../auth-cookies.js';

/** Double-submit check for endpoints authenticated by the refresh cookie. */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly cookies: AuthCookies) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!this.cookies.hasValidCsrfToken(request)) {
      throw new ForbiddenException('Missing or invalid CSRF token');
    }
    return true;
  }
}
