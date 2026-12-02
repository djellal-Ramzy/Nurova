import { randomBytes } from 'node:crypto';
import { parseKeyring, SecretBox, SecretBoxError, type Keyring, type Sealed } from './secret-box.js';

const KEY_BYTES = 32;
const SHORT_KEY_BYTES = 16;
const FIRST = 1;
const SECOND = 2;

const keyOf = (): string => randomBytes(KEY_BYTES).toString('base64');
const keyring = (keys: Record<number, string>, activeVersion: number): Keyring => parseKeyring(JSON.stringify(keys), String(activeVersion)) as Keyring;

const SECRETS = { apiId: 'merchant-42', apiToken: 'tok_live_9f3a1c' };
const AAD = 'b3f1c2d4-0000-7000-8000-000000000001:mock-full';

/** Flips one character of the base64url segment at `index` of the sealed text. */
const tamper = (sealed: Sealed, index: number): Sealed => {
  const parts = sealed.ciphertext.split('.');
  const segment = parts[index] ?? '';
  const flipped = (segment[0] === 'A' ? 'B' : 'A') + segment.slice(1);
  parts[index] = flipped;
  return { ...sealed, ciphertext: parts.join('.') };
};

describe('SecretBox', () => {
  const first = keyOf();
  const box = new SecretBox(keyring({ [FIRST]: first }, FIRST));

  it('opens what it sealed', () => {
    const sealed = box.seal(SECRETS, AAD);
    expect(sealed.keyVersion).toBe(FIRST);
    expect(box.open(sealed, AAD)).toEqual(SECRETS);
  });

  it('never stores the plaintext and uses a fresh IV each time', () => {
    const a = box.seal(SECRETS, AAD);
    const b = box.seal(SECRETS, AAD);
    expect(a.ciphertext).not.toContain(SECRETS.apiToken);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('refuses a tampered ciphertext, tag or IV', () => {
    const sealed = box.seal(SECRETS, AAD);
    const IV = 1;
    const TAG = 2;
    const DATA = 3;
    [IV, TAG, DATA].forEach((index) => {
      expect(() => box.open(tamper(sealed, index), AAD)).toThrow(SecretBoxError);
    });
  });

  it('refuses another credential context (AAD)', () => {
    const sealed = box.seal(SECRETS, AAD);
    expect(() => box.open(sealed, 'another-id:mock-full')).toThrow(SecretBoxError);
  });

  it('refuses an unknown format or key version', () => {
    const sealed = box.seal(SECRETS, AAD);
    expect(() => box.open({ ...sealed, ciphertext: 'not-sealed' }, AAD)).toThrow(SecretBoxError);
    expect(() => box.open({ ...sealed, keyVersion: SECOND }, AAD)).toThrow(SecretBoxError);
  });

  it('opens values sealed with an older key after rotation, and seals with the new one', () => {
    const old = box.seal(SECRETS, AAD);
    const rotated = new SecretBox(keyring({ [FIRST]: first, [SECOND]: keyOf() }, SECOND));
    expect(rotated.open(old, AAD)).toEqual(SECRETS);
    expect(rotated.seal(SECRETS, AAD).keyVersion).toBe(SECOND);
  });

  it('error messages never contain the secrets', () => {
    const sealed = box.seal(SECRETS, AAD);
    try {
      box.open(sealed, 'wrong');
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain(SECRETS.apiToken);
    }
  });

  it('without a keyring, refuses to seal or open', () => {
    const disabled = new SecretBox(null);
    expect(disabled.isConfigured).toBe(false);
    expect(() => disabled.seal(SECRETS, AAD)).toThrow(SecretBoxError);
  });
});

describe('parseKeyring', () => {
  it('is null when nothing is configured', () => {
    expect(parseKeyring(undefined, undefined)).toBeNull();
    expect(parseKeyring('', '')).toBeNull();
  });

  it('reads versioned base64 keys and the active version', () => {
    const parsed = parseKeyring(JSON.stringify({ [FIRST]: keyOf(), [SECOND]: keyOf() }), String(SECOND));
    expect(parsed?.activeVersion).toBe(SECOND);
    expect(parsed?.keys.size).toBe(SECOND);
  });

  it('refuses keys that are not 32 bytes', () => {
    const short = randomBytes(SHORT_KEY_BYTES).toString('base64');
    expect(() => parseKeyring(JSON.stringify({ [FIRST]: short }), String(FIRST))).toThrow('32 bytes');
  });

  it('refuses an active version that has no key, or a missing active version', () => {
    const keys = JSON.stringify({ [FIRST]: keyOf() });
    expect(() => parseKeyring(keys, String(SECOND))).toThrow('INTEGRATIONS_ENCRYPTION_ACTIVE_KEY');
    expect(() => parseKeyring(keys, undefined)).toThrow('INTEGRATIONS_ENCRYPTION_ACTIVE_KEY');
  });

  it('refuses malformed JSON and non-numeric versions', () => {
    expect(() => parseKeyring('{oops', String(FIRST))).toThrow('INTEGRATIONS_ENCRYPTION_KEYS');
    expect(() => parseKeyring(JSON.stringify({ one: keyOf() }), String(FIRST))).toThrow('INTEGRATIONS_ENCRYPTION_KEYS');
  });
});
