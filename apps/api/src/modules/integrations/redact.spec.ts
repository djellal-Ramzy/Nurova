import { REDACTED, redact } from './redact.js';

const WEIGHT_KG = 2;
const PRIMITIVE = 3;

describe('redact', () => {
  it('hides credential-like fields at any depth, whatever their case', () => {
    const out = redact({
      headers: { Authorization: 'Bearer abc', 'X-API-KEY': 'k1', 'x-api-id': 'id1', Cookie: 'sid=1' },
      body: { token: 't', apiToken: 't2', secret: 's', password: 'p', client_secret: 'c', guid: 'g' },
    });
    expect(out).toEqual({
      headers: { Authorization: REDACTED, 'X-API-KEY': REDACTED, 'x-api-id': REDACTED, Cookie: REDACTED },
      body: { token: REDACTED, apiToken: REDACTED, secret: REDACTED, password: REDACTED, client_secret: REDACTED, guid: REDACTED },
    });
  });

  it('hides personal data fields: names, phones, addresses', () => {
    const out = redact({
      parcels: [{ firstname: 'Amina', familyname: 'B', contact_phone: '0555123456', address: '12 rue X', to_commune_name: 'Bab Ezzouar', weight: WEIGHT_KG }],
    });
    expect(out).toEqual({
      parcels: [{ firstname: REDACTED, familyname: REDACTED, contact_phone: REDACTED, address: REDACTED, to_commune_name: 'Bab Ezzouar', weight: WEIGHT_KG }],
    });
  });

  it('hides Algerian phone numbers wherever they appear in text', () => {
    expect(redact({ note: 'call +213 555 12 34 56 or 0661-22-33-44 tomorrow' })).toEqual({ note: `call ${REDACTED} or ${REDACTED} tomorrow` });
  });

  it('hides fields named by the caller (a provider credential schema)', () => {
    expect(redact({ shop_key: 'abc', tracking: 'YAL-1' }, ['shop_key'])).toEqual({ shop_key: REDACTED, tracking: 'YAL-1' });
  });

  it('leaves the input untouched and handles primitives, arrays and cycles', () => {
    const input: Record<string, unknown> = { token: 'x', list: [1, 'a'] };
    input.self = input;
    const out = redact(input) as Record<string, unknown>;
    expect(input.token).toBe('x');
    expect(out.list).toEqual([1, 'a']);
    expect(out.self).toBe('[circular]');
    expect(redact(null)).toBeNull();
    expect(redact(PRIMITIVE)).toBe(PRIMITIVE);
  });
});
