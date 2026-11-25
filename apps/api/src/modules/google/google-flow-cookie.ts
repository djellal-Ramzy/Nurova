import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthSettings, MS_PER_MINUTE } from '../../common/security/auth-settings.js';

/** The cookie is only sent back to the Google endpoints. */
export const GOOGLE_FLOW_PATH = '/api/customer/auth/google';
const FLOW_TTL_MINUTES = 10;
const FLOW_TTL_MS = FLOW_TTL_MINUTES * MS_PER_MINUTE;
/** Separates these MACs from any other use of the same secret. */
const MAC_DOMAIN = 'nuvora:google-flow:';

/** What the browser carries between "start" and Google's redirect back. */
export type GoogleFlow = {
  state: string;
  codeVerifier: string;
  nonce: string;
  locale: string;
  /** Expiry, epoch milliseconds. */
  exp: number;
};

const isGoogleFlow = (value: unknown): value is GoogleFlow => {
  if (typeof value !== 'object' || value === null) return false;
  const flow = value as Record<string, unknown>; // narrowed to an object above
  return (
    typeof flow.state === 'string' &&
    typeof flow.codeVerifier === 'string' &&
    typeof flow.nonce === 'string' &&
    typeof flow.locale === 'string' &&
    typeof flow.exp === 'number'
  );
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * Short-lived, HMAC-signed, HttpOnly cookie holding the PKCE verifier, state
 * and nonce of one Google sign-in. SameSite=Lax, not Strict: it must come
 * back on the top-level redirect from accounts.google.com.
 */
@Injectable()
export class GoogleFlowCookie {
  constructor(private readonly settings: AuthSettings) {}

  private get name(): string {
    return this.settings.cookieSecure ? '__Secure-nv_gflow' : 'nv_gflow';
  }

  set(response: Response, flow: Omit<GoogleFlow, 'exp'>): void {
    const payload = Buffer.from(JSON.stringify({ ...flow, exp: Date.now() + FLOW_TTL_MS })).toString('base64url');
    response.cookie(this.name, `${payload}.${this.mac(payload)}`, {
      httpOnly: true,
      secure: this.settings.cookieSecure,
      sameSite: 'lax',
      path: GOOGLE_FLOW_PATH,
      maxAge: FLOW_TTL_MS,
      ...(this.settings.cookieDomain ? { domain: this.settings.cookieDomain } : {}),
    });
  }

  /** The flow, or null when the cookie is missing, forged or expired. */
  read(request: Request): GoogleFlow | null {
    const cookies: unknown = request.cookies;
    const raw = typeof cookies === 'object' && cookies !== null ? (cookies as Record<string, unknown>)[this.name] : undefined;
    if (typeof raw !== 'string') return null;
    const [payload, mac] = raw.split('.');
    if (!payload || !mac || !this.macMatches(payload, mac)) return null;
    const flow = parseJson(Buffer.from(payload, 'base64url').toString('utf8'));
    return isGoogleFlow(flow) && flow.exp > Date.now() ? flow : null;
  }

  clear(response: Response): void {
    response.clearCookie(this.name, {
      httpOnly: true,
      secure: this.settings.cookieSecure,
      sameSite: 'lax',
      path: GOOGLE_FLOW_PATH,
      ...(this.settings.cookieDomain ? { domain: this.settings.cookieDomain } : {}),
    });
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.settings.refreshTokenPepper).update(`${MAC_DOMAIN}${payload}`).digest('base64url');
  }

  private macMatches(payload: string, mac: string): boolean {
    const expected = Buffer.from(this.mac(payload));
    const received = Buffer.from(mac);
    return expected.length === received.length && timingSafeEqual(expected, received);
  }
}
