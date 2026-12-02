import type { CustomerAccessTokenResponse } from '@nuvora/contracts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { setMarketingConsent } from '@/features/customer-auth/api';
import { applyCustomerGrant } from '@/features/customer-auth/session/customer-session-store';
import { en } from '@/i18n/dictionaries/en';
import { formatPrice } from '@/i18n/format';
import { createAddressSchema, createDeleteAccountSchema, formatOrderTotal } from './schemas';

const HTTP_NO_CONTENT = 204;
const ALGIERS = 16;
const TOO_LONG = 201;
const TOTAL = 4500;

describe('address form', () => {
  const schema = createAddressSchema(en);

  test('requires a wilaya; the commune and the details are optional', () => {
    expect(schema.safeParse({ wilayaId: '', communeId: '', addressLine: '', landmark: '', isDefault: false }).success).toBe(false);
    expect(schema.parse({ wilayaId: String(ALGIERS), communeId: '', addressLine: '', landmark: '', isDefault: false })).toMatchObject({
      wilayaId: ALGIERS,
      communeId: null,
    });
  });

  test('limits the address line to what the API accepts', () => {
    const line = 'x'.repeat(TOO_LONG);
    expect(schema.safeParse({ wilayaId: String(ALGIERS), communeId: '', addressLine: line, landmark: '', isDefault: false }).success).toBe(false);
  });
});

describe('deleting the account', () => {
  test('needs the password when the account has one', () => {
    expect(createDeleteAccountSchema(en, true).safeParse({ password: '' }).success).toBe(false);
    expect(createDeleteAccountSchema(en, true).safeParse({ password: 'anything' }).success).toBe(true);
  });

  test('needs no password for an account created with Google', () => {
    expect(createDeleteAccountSchema(en, false).safeParse({ password: '' }).success).toBe(true);
  });
});

describe('orders', () => {
  test('show the decimal total from the API as a localized DZD price', () => {
    expect(formatOrderTotal('ar', '4500.00')).toBe(formatPrice('ar', TOTAL));
  });
});

describe('marketing consent', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('is saved with PUT on the consent endpoint', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: HTTP_NO_CONTENT });
    });
    applyCustomerGrant({ accessToken: 'token-1', tokenType: 'Bearer', expiresIn: 1, customer: {} as CustomerAccessTokenResponse['customer'] });

    await setMarketingConsent(false);
    expect(calls[0]?.url).toContain('/api/customer/me/consents/marketing-email');
    expect(calls[0]?.init.method).toBe('PUT');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ granted: false });
  });
});
