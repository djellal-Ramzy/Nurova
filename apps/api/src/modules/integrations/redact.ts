export const REDACTED = '[redacted]';
const CIRCULAR = '[circular]';

/** Key fragments that mark a credential, compared on lowercase letters and digits only ("X-API-KEY" → "xapikey"). */
const CREDENTIAL_FRAGMENTS = ['token', 'secret', 'password', 'passwd', 'authorization', 'cookie', 'apikey', 'apiid', 'credential', 'guid', 'privatekey', 'signature'] as const;
/** Key fragments that mark personal data about the customer. */
const PERSONAL_FRAGMENTS = ['phone', 'mobile', 'address', 'email'] as const;
/** Whole keys that are a person's name ("to_commune_name" stays visible). */
const NAME_KEYS: ReadonlySet<string> = new Set(['name', 'firstname', 'lastname', 'familyname', 'fullname', 'customername', 'recipientname', 'contactname']);

// An Algerian phone number inside text, with optional separators: +213/00213/0, then a mobile (5-7 + 8 digits) or landline (2-4 + 7 digits).
// Matches "+213 555 12 34 56", "0661-22-33-44", "021 23 45 67"; rejects "12345678901234" (no prefix) and digits glued to other digits.
// https://regex101.com/?flavor=javascript&flags=g&regex=(%3F%3C!%5Cd)(%3F%3A%5C%2B213%7C00213%7C0)%5Cs*(%3F%3A%5B5-7%5D(%3F%3A%5B%5Cs.-%5D*%5Cd)%7B8%7D%7C%5B2-4%5D(%3F%3A%5B%5Cs.-%5D*%5Cd)%7B7%7D)(%3F!%5Cd)&testString=call%20%2B213%20555%2012%2034%2056%20or%200661-22-33-44%0A021%2023%2045%2067%0A12345678901234
const PHONE_IN_TEXT = /(?<!\d)(?:\+213|00213|0)\s*(?:[5-7](?:[\s.-]*\d){8}|[2-4](?:[\s.-]*\d){7})(?!\d)/g;

// Anything but a lowercase letter or digit. Matches "-", "_" and " " in "x-api_key 1"; rejects "a" and "7".
// https://regex101.com/?flavor=javascript&flags=g&regex=%5B%5Ea-z0-9%5D&testString=x-api_key%201
const NON_ALPHANUMERIC = /[^a-z0-9]/g;

const normalizeKey = (key: string): string => key.toLowerCase().replace(NON_ALPHANUMERIC, '');

const isSensitiveKey = (key: string, extra: ReadonlySet<string>): boolean => {
  const normalized = normalizeKey(key);
  return (
    extra.has(normalized) ||
    NAME_KEYS.has(normalized) ||
    CREDENTIAL_FRAGMENTS.some((fragment) => normalized.includes(fragment)) ||
    PERSONAL_FRAGMENTS.some((fragment) => normalized.includes(fragment))
  );
};

const redactValue = (value: unknown, extra: ReadonlySet<string>, seen: WeakSet<object>): unknown => {
  if (typeof value === 'string') return value.replace(PHONE_IN_TEXT, REDACTED);
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) return CIRCULAR;
  seen.add(value);
  const result = Array.isArray(value)
    ? value.map((item) => redactValue(item, extra, seen))
    : Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, isSensitiveKey(key, extra) ? REDACTED : redactValue(item, extra, seen)]),
      );
  seen.delete(value);
  return result;
};

/**
 * A copy of `value` safe to log or store in integration_logs: credentials
 * (tokens, keys, passwords, auth headers), customer names, phones,
 * addresses and e-mails are replaced, and Algerian phone numbers are masked
 * inside any text. `extraKeys` adds a provider's own secret field names
 * (from its credential schema). The input is not modified.
 */
export const redact = (value: unknown, extraKeys: readonly string[] = []): unknown =>
  redactValue(value, new Set(extraKeys.map(normalizeKey)), new WeakSet());
