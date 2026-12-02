export type PasswordPolicy = {
  minLength: number;
  /** Upper bound protects the hasher from multi-megabyte inputs. */
  maxLength: number;
  /** Required number of distinct classes among lower, upper, digit, symbol (0–4). */
  minCharacterClasses: number;
};

const DEFAULT_MIN_LENGTH = 12;
const DEFAULT_MAX_LENGTH = 128;
const DEFAULT_MIN_CHARACTER_CLASSES = 3;
/** Name or e-mail fragments shorter than this are too generic to reject on. */
const MIN_PERSONAL_TOKEN_LENGTH = 4;

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: DEFAULT_MIN_LENGTH,
  maxLength: DEFAULT_MAX_LENGTH,
  minCharacterClasses: DEFAULT_MIN_CHARACTER_CLASSES,
};

export type PasswordContext = {
  email?: string;
  fullName?: string;
};

export type PasswordViolation =
  | 'too_short'
  | 'too_long'
  | 'not_enough_character_classes'
  | 'contains_personal_info'
  | 'too_common';

/** Small deny-list of passwords that satisfy naive composition rules. */
const COMMON_PASSWORDS = new Set([
  'password1234',
  'password123!',
  'p@ssw0rd1234',
  'azertyuiop123',
  'qwertyuiop123',
  'administrator1',
  'welcome12345',
  'nuvora123456',
  'changeme1234',
  '123456789abc',
]);

// Character classes are Unicode-aware so Arabic and accented letters count.
// Any lowercase letter: matches "é" and "a"; rejects "A" and "7".
// https://regex101.com/?flavor=javascript&flags=u&regex=%5Cp%7BLl%7D&testString=%C3%A9%0Aa%0AA%0A7
const LOWERCASE_LETTER = /\p{Ll}/u;
// Any uppercase letter: matches "É" and "A"; rejects "a" and "7".
// https://regex101.com/?flavor=javascript&flags=u&regex=%5Cp%7BLu%7D&testString=%C3%89%0AA%0Aa%0A7
const UPPERCASE_LETTER = /\p{Lu}/u;
// Any decimal digit, any script: matches "7" and "٣"; rejects "a" and "!".
// https://regex101.com/?flavor=javascript&flags=u&regex=%5Cp%7BNd%7D&testString=7%0A%D9%A3%0Aa%0A!
const DECIMAL_DIGIT = /\p{Nd}/u;
// Anything that is neither a letter nor a digit: matches "!" and " "; rejects "a" and "7".
// https://regex101.com/?flavor=javascript&flags=u&regex=%5B%5E%5Cp%7BL%7D%5Cp%7BNd%7D%5D&testString=!%0A%20%0Aa%0A7
const SYMBOL = /[^\p{L}\p{Nd}]/u;

const CHARACTER_CLASS_PATTERNS: readonly RegExp[] = [
  LOWERCASE_LETTER,
  UPPERCASE_LETTER,
  DECIMAL_DIGIT,
  SYMBOL,
];

// Runs of whitespace between name parts: matches " " and "\t "; rejects "a".
// https://regex101.com/?flavor=javascript&regex=%5Cs%2B&testString=Amina%20%20Benali%0Aa
const WHITESPACE_RUN = /\s+/;

const countCharacterClasses = (password: string): number =>
  CHARACTER_CLASS_PATTERNS.filter((pattern) => pattern.test(password)).length;

const personalTokens = ({ email, fullName }: PasswordContext): string[] => {
  const localPart = email?.split('@')[0] ?? '';
  const nameParts = fullName?.split(WHITESPACE_RUN) ?? [];
  return [localPart, ...nameParts]
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length >= MIN_PERSONAL_TOKEN_LENGTH);
};

export const validatePassword = (
  password: string,
  policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY,
  context: PasswordContext = {},
): PasswordViolation[] => {
  const violations: PasswordViolation[] = [];
  const length = [...password].length;

  if (length < policy.minLength) violations.push('too_short');
  if (length > policy.maxLength) violations.push('too_long');
  if (countCharacterClasses(password) < policy.minCharacterClasses) {
    violations.push('not_enough_character_classes');
  }

  const lowered = password.toLowerCase();
  if (personalTokens(context).some((token) => lowered.includes(token))) {
    violations.push('contains_personal_info');
  }
  if (COMMON_PASSWORDS.has(lowered)) violations.push('too_common');

  return violations;
};

const VIOLATION_MESSAGES: Record<PasswordViolation, (policy: PasswordPolicy) => string> = {
  too_short: (policy) => `Password must be at least ${policy.minLength} characters long.`,
  too_long: (policy) => `Password must be at most ${policy.maxLength} characters long.`,
  not_enough_character_classes: (policy) =>
    `Password must mix at least ${policy.minCharacterClasses} of: lowercase, uppercase, digits, symbols.`,
  contains_personal_info: () => 'Password must not contain your name or e-mail address.',
  too_common: () => 'Password is too common.',
};

export const describePasswordViolation = (
  violation: PasswordViolation,
  policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY,
): string => VIOLATION_MESSAGES[violation](policy);

/** Canonical form for back-office e-mail addresses: trimmed, lowercased. */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();
