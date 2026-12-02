import { DEFAULT_PASSWORD_POLICY, validatePassword } from '@nuvora/validation';
import { redactSensitive } from '../../modules/audit/audit.service.js';
import type { AuthSettings } from './auth-settings.js';
import { PasswordHasherService } from './password-hasher.service.js';
import { RefreshTokenCodec } from './refresh-token.codec.js';

const PEPPER_LENGTH = 32;
const SESSION_ID = '0190f1c2-7a3b-7c4d-8e5f-0123456789ab';

describe('RefreshTokenCodec', () => {
  // Only the pepper is read by the codec.
  const settings = {
    refreshTokenPepper: 'p'.repeat(PEPPER_LENGTH),
  } as AuthSettings;
  const codec = new RefreshTokenCodec(settings);

  it('round-trips session id and secret', () => {
    const secret = codec.generateSecret();
    expect(codec.parse(codec.format(SESSION_ID, secret))).toEqual({
      sessionId: SESSION_ID,
      secret,
    });
  });

  it.each([
    undefined,
    '',
    'garbage',
    `${SESSION_ID}.`,
    `not-a-uuid.abc`,
    `${SESSION_ID}.a b`,
  ])('rejects malformed token %j', (token) => {
    expect(codec.parse(token)).toBeNull();
  });

  it('stores a keyed hash, never the secret, and compares in constant time', () => {
    const secret = codec.generateSecret();
    const stored = codec.hash(secret);
    expect(stored).not.toContain(secret);
    expect(codec.matches(secret, stored)).toBe(true);
    expect(codec.matches(codec.generateSecret(), stored)).toBe(false);
    expect(codec.matches(secret, 'not-hex')).toBe(false);
  });

  it('depends on the server-side pepper', () => {
    const other = new RefreshTokenCodec({
      refreshTokenPepper: 'q'.repeat(PEPPER_LENGTH),
    } as AuthSettings);
    const secret = codec.generateSecret();
    expect(other.hash(secret)).not.toBe(codec.hash(secret));
  });
});

describe('PasswordHasherService', () => {
  const hasher = new PasswordHasherService();

  it('hashes with Argon2id and verifies', async () => {
    const hash = await hasher.hash('Correct-Horse-9-Battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    await expect(hasher.verify(hash, 'Correct-Horse-9-Battery')).resolves.toBe(
      true,
    );
    await expect(hasher.verify(hash, 'wrong')).resolves.toBe(false);
    expect(hasher.needsRehash(hash)).toBe(false);
  });

  it('treats malformed hashes as a failed verification and flags them for rehash', async () => {
    await expect(hasher.verify('not-a-hash', 'anything')).resolves.toBe(false);
    expect(
      hasher.needsRehash('$argon2i$v=19$m=4096,t=3,p=1$c2FsdA$aGFzaA'),
    ).toBe(true);
  });
});

describe('password policy', () => {
  it('accepts a long mixed password', () => {
    expect(validatePassword('Blue-Desert-Lamp-42')).toEqual([]);
  });

  it('reports every violated rule', () => {
    expect(validatePassword('short')).toEqual([
      'too_short',
      'not_enough_character_classes',
    ]);
  });

  it('rejects passwords containing the e-mail local part or the name', () => {
    expect(
      validatePassword('Amina-Strong-2026', DEFAULT_PASSWORD_POLICY, {
        fullName: 'Amina Benali',
      }),
    ).toContain('contains_personal_info');
    expect(
      validatePassword('Xbenali.ops-2026', DEFAULT_PASSWORD_POLICY, {
        email: 'benali.ops@nuvora.dz',
      }),
    ).toContain('contains_personal_info');
  });
});

describe('audit redaction', () => {
  it('redacts credential-looking keys at any depth', () => {
    expect(
      redactSensitive({
        email: 'a@b.c',
        password: 'x',
        nested: { refreshToken: 'y', items: [{ totpSecret: 'z', name: 'ok' }] },
      }),
    ).toEqual({
      email: 'a@b.c',
      password: '[redacted]',
      nested: {
        refreshToken: '[redacted]',
        items: [{ totpSecret: '[redacted]', name: 'ok' }],
      },
    });
  });
});
