import { Injectable } from '@nestjs/common';
import { AuthCookies } from '../auth/auth-cookies.js';

/** The customer refresh cookie is only ever sent to the customer auth endpoints. */
export const CUSTOMER_AUTH_COOKIE_PATH = '/api/customer/auth';

/**
 * Same transport as staff (HttpOnly refresh cookie + double-submit CSRF
 * cookie), under its own names and path: a staff session and a customer
 * session in one browser never see each other's cookies.
 */
@Injectable()
export class CustomerAuthCookies extends AuthCookies {
  protected override readonly refreshBaseName = 'nv_crt';
  protected override readonly csrfBaseName = 'nv_ccsrf';
  protected override readonly cookiePath = CUSTOMER_AUTH_COOKIE_PATH;
}
