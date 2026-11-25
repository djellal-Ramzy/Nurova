import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AUTH_CSRF_HEADER } from '@nuvora/contracts';
import type { CookieOptions, Request, Response } from 'express';
import { AuthSettings } from '../../common/security/auth-settings.js';

/** The refresh cookie is only ever sent to the auth endpoints. */
export const AUTH_COOKIE_PATH = '/api/auth';
const CSRF_TOKEN_BYTES = 32;

/**
 * Browser token transport.
 *
 * - Refresh token: HttpOnly, SameSite=Strict, Secure (prod), path /api/auth.
 *   JavaScript can never read it.
 * - CSRF token: readable cookie + matching request header (double submit),
 *   required on the cookie-authenticated endpoints (refresh, logout).
 * - Access token: response body only, kept in memory by the SPA and sent as
 *   a Bearer header, so the rest of the API is not CSRF-exposed.
 */
@Injectable()
export class AuthCookies {
  /** Overridden by CustomerAuthCookies: same mechanics, other names and path. */
  protected readonly refreshBaseName: string = 'nv_rt';
  protected readonly csrfBaseName: string = 'nv_csrf';
  protected readonly cookiePath: string = AUTH_COOKIE_PATH;

  constructor(protected readonly settings: AuthSettings) {}

  /** "__Secure-" makes browsers refuse the cookie unless it is Secure. */
  private get refreshCookieName(): string {
    return this.settings.cookieSecure ? `__Secure-${this.refreshBaseName}` : this.refreshBaseName;
  }

  private get csrfCookieName(): string {
    return this.settings.cookieSecure ? `__Secure-${this.csrfBaseName}` : this.csrfBaseName;
  }

  private baseOptions(): CookieOptions {
    return {
      secure: this.settings.cookieSecure,
      sameSite: 'strict',
      ...(this.settings.cookieDomain
        ? { domain: this.settings.cookieDomain }
        : {}),
    };
  }

  setSessionCookies(
    response: Response,
    refreshToken: string,
    expiresAt: Date,
  ): void {
    response.cookie(this.refreshCookieName, refreshToken, {
      ...this.baseOptions(),
      httpOnly: true,
      path: this.cookiePath,
      expires: expiresAt,
    });
    response.cookie(
      this.csrfCookieName,
      randomBytes(CSRF_TOKEN_BYTES).toString('base64url'),
      {
        ...this.baseOptions(),
        httpOnly: false,
        path: '/',
        expires: expiresAt,
      },
    );
  }

  clearSessionCookies(response: Response): void {
    response.clearCookie(this.refreshCookieName, {
      ...this.baseOptions(),
      httpOnly: true,
      path: this.cookiePath,
    });
    response.clearCookie(this.csrfCookieName, {
      ...this.baseOptions(),
      path: '/',
    });
  }

  readRefreshToken(request: Request): string | undefined {
    return this.readCookie(request, this.refreshCookieName);
  }

  hasValidCsrfToken(request: Request): boolean {
    const cookie = this.readCookie(request, this.csrfCookieName);
    const header = request.get(AUTH_CSRF_HEADER);
    if (!cookie || !header) return false;
    const expected = Buffer.from(cookie);
    const received = Buffer.from(header);
    return (
      expected.length === received.length && timingSafeEqual(expected, received)
    );
  }

  private readCookie(request: Request, name: string): string | undefined {
    const cookies: unknown = request.cookies;
    if (typeof cookies !== 'object' || cookies === null) return undefined;
    const value: unknown = (cookies as Record<string, unknown>)[name]; // cookie-parser yields a string map
    return typeof value === 'string' ? value : undefined;
  }
}
