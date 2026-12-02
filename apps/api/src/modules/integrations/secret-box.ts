import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
/** 96-bit IVs: the size GCM is specified for; random per message. */
const IV_BYTES = 12;
const TAG_BYTES = 16;
const FORMAT_VERSION = 'v1';
const SEGMENTS = 4;

export type Keyring = { readonly activeVersion: number; readonly keys: ReadonlyMap<number, Buffer> };
export type SecretValues = Readonly<Record<string, string>>;
/** What is stored: the sealed text and the key version that sealed it. */
export type Sealed = { readonly ciphertext: string; readonly keyVersion: number };

/**
 * Thrown for every failure (no key, unknown version, tampered or foreign
 * ciphertext). Deliberately vague: the message never carries key material,
 * plaintext or which check failed.
 */
export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretBoxError';
  }
}

// A key version: a positive integer without leading zeros. Matches "1", "12"; rejects "0", "01", "one", "-1".
// https://regex101.com/?flavor=javascript&regex=%5E%5B1-9%5D%5Cd*%24&testString=1%0A12%0A0%0A01%0Aone%0A-1
const VERSION = /^[1-9]\d*$/;

const configError = (message: string): Error => new Error(`Invalid environment configuration: ${message}`);

const parseVersion = (raw: string, variable: string): number => {
  if (!VERSION.test(raw)) throw configError(`${variable} must use positive integer key versions`);
  return Number(raw);
};

const decodeKey = (version: number, encoded: unknown): [number, Buffer] => {
  const key = typeof encoded === 'string' ? Buffer.from(encoded, 'base64') : Buffer.alloc(0);
  if (key.length !== KEY_BYTES) throw configError(`INTEGRATIONS_ENCRYPTION_KEYS key ${version} must be 32 bytes, base64-encoded`);
  return [version, key];
};

const readKeysJson = (json: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // Reported below without echoing the value, which holds key material.
  }
  throw configError('INTEGRATIONS_ENCRYPTION_KEYS must be a JSON object like {"1":"<base64 32 bytes>"}');
};

/**
 * Reads INTEGRATIONS_ENCRYPTION_KEYS ({"<version>": "<base64 key>"}) and
 * INTEGRATIONS_ENCRYPTION_ACTIVE_KEY. Null when neither is set; throws on
 * anything malformed so a bad key never reaches production silently.
 */
export const parseKeyring = (keysJson: string | undefined, activeVersion: string | undefined): Keyring | null => {
  if (!keysJson && !activeVersion) return null;
  const entries = Object.entries(readKeysJson(keysJson ?? '{}')).map(([version, encoded]) =>
    decodeKey(parseVersion(version, 'INTEGRATIONS_ENCRYPTION_KEYS'), encoded),
  );
  if (entries.length === 0) throw configError('INTEGRATIONS_ENCRYPTION_KEYS must hold at least one key');
  const keys = new Map(entries);
  const active = activeVersion ? parseVersion(activeVersion, 'INTEGRATIONS_ENCRYPTION_ACTIVE_KEY') : null;
  if (active === null || !keys.has(active)) {
    throw configError('INTEGRATIONS_ENCRYPTION_ACTIVE_KEY must name one of the versions in INTEGRATIONS_ENCRYPTION_KEYS');
  }
  return { activeVersion: active, keys };
};

const isSecretValues = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((item) => typeof item === 'string');

/**
 * Authenticated encryption (AES-256-GCM) of integration secrets at rest.
 * Each value gets a random 96-bit IV; the AAD binds the ciphertext to its
 * row (credential id + provider), so a ciphertext copied onto another row
 * does not open. Keys are versioned: old versions keep opening after a
 * rotation, new seals always use the active one.
 *
 * Sealed text: "v1.<iv>.<tag>.<ciphertext>", each part base64url.
 */
export class SecretBox {
  constructor(private readonly keyring: Keyring | null) {}

  get isConfigured(): boolean {
    return this.keyring !== null;
  }

  get activeVersion(): number | null {
    return this.keyring?.activeVersion ?? null;
  }

  seal(values: SecretValues, aad: string): Sealed {
    const keyring = this.requireKeyring();
    const key = keyring.keys.get(keyring.activeVersion) as Buffer;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const data = Buffer.concat([cipher.update(JSON.stringify(values), 'utf8'), cipher.final()]);
    const parts = [FORMAT_VERSION, iv, cipher.getAuthTag(), data].map((part) => (typeof part === 'string' ? part : part.toString('base64url')));
    return { ciphertext: parts.join('.'), keyVersion: keyring.activeVersion };
  }

  open(sealed: Sealed, aad: string): Record<string, string> {
    const key = this.requireKeyring().keys.get(sealed.keyVersion);
    if (!key) throw new SecretBoxError('Unknown encryption key version');
    const parts = sealed.ciphertext.split('.');
    const [format, iv, tag, data] = parts;
    if (parts.length !== SEGMENTS || format !== FORMAT_VERSION || !iv || !tag || !data) {
      throw new SecretBoxError('Unreadable sealed value');
    }
    const plaintext = this.decrypt(key, Buffer.from(iv, 'base64url'), Buffer.from(tag, 'base64url'), Buffer.from(data, 'base64url'), aad);
    const values: unknown = JSON.parse(plaintext);
    if (!isSecretValues(values)) throw new SecretBoxError('Unreadable sealed value');
    return values;
  }

  private decrypt(key: Buffer, iv: Buffer, tag: Buffer, data: Buffer, aad: string): string {
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new SecretBoxError('Unreadable sealed value');
    try {
      const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
      throw new SecretBoxError('Sealed value failed authentication');
    }
  }

  private requireKeyring(): Keyring {
    if (!this.keyring) throw new SecretBoxError('Integration encryption keys are not configured');
    return this.keyring;
  }
}
