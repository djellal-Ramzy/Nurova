import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';

/** People read a quote for a few seconds at least; a bot posting faster is refused like any invalid request. */
export const QUOTE_MIN_AGE_MS = 3_000;
/** After this, prices and delivery are quoted again. */
export const QUOTE_MAX_AGE_MS = 7_200_000;

const KEY_BYTES = 32;
const NONCE_BYTES = 9;
const KEY_INFO = 'nuvora:checkout-quote:v1';
const DECIMAL = 10;
/** issuedAt, nonce, signature. */
const TOKEN_PARTS = 3;

export const invalidRequest = (): BadRequestException => new BadRequestException({ message: 'This request could not be processed', code: 'invalid_request' });

/**
 * Quote tokens: "<issuedAt>.<nonce>.<hmac>", HMAC-SHA256 with a key derived
 * from the access-token secret. They prove the order follows a quote shown at
 * least QUOTE_MIN_AGE_MS earlier; they carry no price (the order is always
 * re-priced) and are not single-use (idempotency and the duplicate guard
 * cover repeats).
 */
@Injectable()
export class QuoteTokens {
  private readonly key: Buffer;

  constructor(config: ConfigService<ValidatedEnvironment, true>) {
    this.key = Buffer.from(hkdfSync('sha256', config.get('JWT_ACCESS_SECRET', { infer: true }), Buffer.alloc(0), KEY_INFO, KEY_BYTES));
  }

  issue(issuedAt = Date.now()): string {
    const body = `${issuedAt}.${randomBytes(NONCE_BYTES).toString('base64url')}`;
    return `${body}.${this.sign(body)}`;
  }

  /** Throws a generic 400 for a forged or too-early token, 409 quote_expired for an old one. */
  verify(token: string, now = Date.now()): void {
    const parts = token.split('.');
    const [issued, nonce, signature] = parts;
    if (parts.length !== TOKEN_PARTS || !issued || !nonce || !signature) throw invalidRequest();
    const expected = Buffer.from(this.sign(`${issued}.${nonce}`));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw invalidRequest();
    const age = now - Number.parseInt(issued, DECIMAL);
    if (!Number.isFinite(age) || age < QUOTE_MIN_AGE_MS) throw invalidRequest();
    if (age > QUOTE_MAX_AGE_MS) throw new ConflictException({ message: 'This checkout is too old: review your order again', code: 'quote_expired' });
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }
}
