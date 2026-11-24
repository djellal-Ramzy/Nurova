import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuthSettings } from './auth-settings.js';

/** 256 bits of entropy: brute force is not a concern, so a fast HMAC is enough. */
const SECRET_BYTES = 32;

// Opaque refresh token "<sessionId>.<base64url secret>", session id being a UUID.
// Matches "0190f1c2-7a3b-7c4d-8e5f-0123456789ab.Zm9v_-" (captures the id and "Zm9v_-");
// rejects "not-a-uuid.Zm9v" and "0190f1c2-7a3b-7c4d-8e5f-0123456789ab.".
// https://regex101.com/?flavor=javascript&flags=i&regex=%5E(%5B0-9a-f%5D%7B8%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B12%7D)%5C.(%5BA-Za-z0-9_-%5D%2B)%24&testString=0190f1c2-7a3b-7c4d-8e5f-0123456789ab.Zm9v_-%0Anot-a-uuid.Zm9v%0A0190f1c2-7a3b-7c4d-8e5f-0123456789ab.
const REFRESH_TOKEN_FORMAT =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]+)$/i;

export type ParsedRefreshToken = { sessionId: string; secret: string };

/**
 * Embedding the session id lets us find the session even when an *old*
 * (already rotated) secret is presented — which is how reuse is detected.
 * Only the HMAC of the secret is stored; the pepper lives outside the DB.
 */
@Injectable()
export class RefreshTokenCodec {
  constructor(private readonly settings: AuthSettings) {}

  generateSecret(): string {
    return randomBytes(SECRET_BYTES).toString('base64url');
  }

  format(sessionId: string, secret: string): string {
    return `${sessionId}.${secret}`;
  }

  parse(token: string | undefined): ParsedRefreshToken | null {
    const match = token ? REFRESH_TOKEN_FORMAT.exec(token) : null;
    if (!match?.[1] || !match[2]) return null;
    return { sessionId: match[1].toLowerCase(), secret: match[2] };
  }

  hash(secret: string): string {
    return createHmac('sha256', this.settings.refreshTokenPepper)
      .update(secret)
      .digest('hex');
  }

  matches(secret: string, storedHash: string): boolean {
    const candidate = Buffer.from(this.hash(secret), 'hex');
    const stored = Buffer.from(storedHash, 'hex');
    return (
      candidate.length === stored.length && timingSafeEqual(candidate, stored)
    );
  }
}
