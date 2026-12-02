import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuthSettings } from '../../common/security/auth-settings.js';

/** Separates these MACs from any other use of the same secret. */
const DOMAIN = 'nuvora:unsubscribe:';

// "<account uuid>.<base64url MAC>". Matches "0190f1c2-7a3b-7c4d-8e5f-0123456789ab.Zm9v_-"; rejects "abc.def" and "0190f1c2-7a3b-7c4d-8e5f-0123456789ab".
// https://regex101.com/?flavor=javascript&flags=i&regex=%5E(%5B0-9a-f%5D%7B8%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B12%7D)%5C.(%5BA-Za-z0-9_-%5D%2B)%24&testString=0190f1c2-7a3b-7c4d-8e5f-0123456789ab.Zm9v_-%0Aabc.def%0A0190f1c2-7a3b-7c4d-8e5f-0123456789ab
const TOKEN_FORMAT = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]+)$/i;

/**
 * One-click unsubscribe links for marketing e-mail: "<account id>.<HMAC>".
 * They do not expire (a link in an old e-mail must still work) and only ever
 * withdraw consent, so a leaked link can do nothing worse.
 */
@Injectable()
export class UnsubscribeTokensService {
  constructor(private readonly settings: AuthSettings) {}

  sign(accountId: string): string {
    return `${accountId}.${this.mac(accountId)}`;
  }

  /** The account id, or null for anything not produced by sign(). */
  verify(token: string): string | null {
    const [, accountId, mac] = TOKEN_FORMAT.exec(token) ?? [];
    if (!accountId || !mac) return null;
    const expected = Buffer.from(this.mac(accountId.toLowerCase()));
    const received = Buffer.from(mac);
    return expected.length === received.length && timingSafeEqual(expected, received) ? accountId.toLowerCase() : null;
  }

  private mac(accountId: string): string {
    return createHmac('sha256', this.settings.refreshTokenPepper).update(`${DOMAIN}${accountId}`).digest('base64url');
  }
}
