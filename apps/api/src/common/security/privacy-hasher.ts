import { createHmac } from 'node:crypto';
import { normalizeIp } from '@nestjs/throttler';

/**
 * Keyed, one-way identifiers for personal data kept only for fraud checks.
 * An IP becomes HMAC-SHA256(key, address), with IPv6 grouped by /64 (one
 * subscriber holds a whole /64) and IPv4-mapped addresses read as IPv4.
 * Without PRIVACY_HASH_KEY nothing is derived, so nothing is stored.
 */
export class PrivacyHasher {
  constructor(private readonly key: string | undefined) {}

  get isConfigured(): boolean {
    return Boolean(this.key);
  }

  ipHash(ipAddress: string | null | undefined): string | null {
    if (!this.key || !ipAddress) return null;
    return createHmac('sha256', this.key).update(`ip:${normalizeIp(ipAddress)}`).digest('hex');
  }
}
