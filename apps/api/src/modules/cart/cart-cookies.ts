import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { AUTH_CSRF_HEADER } from '@nuvora/contracts';
import type { CookieOptions, Request, Response } from 'express';
import { AuthSettings } from '../../common/security/auth-settings.js';

const CART_COOKIE = 'nv_cart';
const CSRF_COOKIE = 'nv_cart_csrf';
/** Only the cart endpoints receive the cart token. */
const CART_COOKIE_PATH = '/api/cart';
const TOKEN_BYTES = 32;
const CART_DAYS = 60;
const MS_PER_DAY = 86_400_000;

/**
 * The anonymous cart's transport: an HttpOnly cookie holding the cart token,
 * and a readable CSRF cookie whose value every change must echo in the
 * x-csrf-token header (double submit). SameSite=Lax keeps the cart when a
 * customer arrives from a link.
 */
/** This browser's CSRF cookie: also the idempotency scope of checkout (a key never replays to another browser). */
export const browserScopeOf = (request: Request): string | undefined => {
  const cookies: unknown = request.cookies;
  if (typeof cookies !== 'object' || cookies === null) return undefined;
  const value: unknown = (cookies as Record<string, unknown>)[CSRF_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

@Injectable()
export class CartCookies {
  constructor(private readonly settings: AuthSettings) {}

  readToken(request: Request): string | undefined {
    return this.read(request, CART_COOKIE);
  }

  newToken(): string {
    return randomBytes(TOKEN_BYTES).toString('base64url');
  }

  setToken(response: Response, token: string): void {
    response.cookie(CART_COOKIE, token, { ...this.base(), httpOnly: true, path: CART_COOKIE_PATH });
  }

  clearToken(response: Response): void {
    response.clearCookie(CART_COOKIE, { ...this.base(), httpOnly: true, path: CART_COOKIE_PATH, maxAge: undefined });
  }

  /** Gives the browser a CSRF token if it has none yet. */
  ensureCsrf(request: Request, response: Response): void {
    if (this.read(request, CSRF_COOKIE)) return;
    response.cookie(CSRF_COOKIE, randomBytes(TOKEN_BYTES).toString('base64url'), { ...this.base(), httpOnly: false, path: '/' });
  }

  assertCsrf(request: Request): void {
    const cookie = this.read(request, CSRF_COOKIE);
    const header = request.get(AUTH_CSRF_HEADER);
    const matches = Boolean(cookie && header) && Buffer.byteLength(cookie ?? '') === Buffer.byteLength(header ?? '') && timingSafeEqual(Buffer.from(cookie ?? ''), Buffer.from(header ?? ''));
    if (!matches) throw new ForbiddenException({ message: 'Missing or invalid CSRF token', code: 'csrf' });
  }

  private base(): CookieOptions {
    return {
      secure: this.settings.cookieSecure,
      sameSite: 'lax',
      maxAge: CART_DAYS * MS_PER_DAY,
      ...(this.settings.cookieDomain ? { domain: this.settings.cookieDomain } : {}),
    };
  }

  private read(request: Request, name: string): string | undefined {
    const cookies: unknown = request.cookies;
    if (typeof cookies !== 'object' || cookies === null || !(name in cookies)) return undefined;
    const value: unknown = (cookies as Record<string, unknown>)[name];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }
}
