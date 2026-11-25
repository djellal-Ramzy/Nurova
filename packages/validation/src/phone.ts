/** Algeria's country calling code. */
const ALGERIA_CODE = '213';

// Separators people type inside a phone number. Matches " ", "-", ".", "(" and ")"; rejects digits and "+".
// https://regex101.com/?flavor=javascript&flags=g&regex=%5B%5Cs.%5C-()%5D&testString=0555%2012-34.56%20(0)
const SEPARATORS = /[\s.\-()]/g;

// National significant number: a mobile (9 digits starting 5, 6 or 7) or a landline (8 digits starting 2, 3 or 4).
// Matches "555123456" and "21234567"; rejects "155123456", "5551234567" and "2123456".
// https://regex101.com/?flavor=javascript&regex=%5E(%3F%3A%5B567%5D%5Cd%7B8%7D%7C%5B234%5D%5Cd%7B7%7D)%24&testString=555123456%0A21234567%0A155123456%0A5551234567%0A2123456
const NATIONAL_NUMBER = /^(?:[567]\d{8}|[234]\d{7})$/;

const PREFIXES = [`+${ALGERIA_CODE}`, `00${ALGERIA_CODE}`, ALGERIA_CODE, '0'] as const;

/**
 * An Algerian phone number in E.164 ("+213555123456"), from the ways people
 * write it: "0555 12 34 56", "+213 555 12 34 56", "00213…", "213…".
 * Null when it is not an Algerian mobile or landline number.
 */
export const normalizeAlgerianPhone = (input: string): string | null => {
  const compact = input.replace(SEPARATORS, '');
  const prefix = PREFIXES.find((candidate) => compact.startsWith(candidate));
  const national = prefix ? compact.slice(prefix.length) : '';
  return NATIONAL_NUMBER.test(national) ? `+${ALGERIA_CODE}${national}` : null;
};
