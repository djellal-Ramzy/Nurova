/**
 * Ad attribution from the browser is untrusted input (spec G1): only known
 * keys are kept, values are trimmed and capped, the landing page keeps its
 * path only, the referrer its host only. Browser ids set by ad pixels
 * (fbp, fbc, ttp) identify a person across sites: they are kept only when
 * the visitor gave ads consent.
 */

/** Campaign keys of one touch, as the web sends them. */
export const TOUCH_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid', 'landing_path', 'referrer_host', 'at'] as const;
export type TouchKey = (typeof TOUCH_KEYS)[number];
export type SanitizedTouch = Partial<Record<TouchKey, string>>;

export type SanitizedAttribution = {
  firstTouch: SanitizedTouch;
  lastTouch: SanitizedTouch;
  /** Only with ads consent. */
  browserIds: { fbp: string | null; fbc: string | null; ttp: string | null };
};

/** Campaign names and click ids are short; anything longer is noise or abuse. */
export const MAX_VALUE_LENGTH = 200;
/** Click ids can be long opaque strings. */
export const MAX_CLICK_ID_LENGTH = 500;
const MAX_HOST_LENGTH = 253;
/** A touch time may be a little in the future (the visitor's clock), not more. */
const CLOCK_DRIFT_MS = 300_000;
const CLICK_IDS: ReadonlySet<TouchKey> = new Set(['fbclid', 'gclid', 'ttclid']);
const BROWSER_ID_KEYS = ['fbp', 'fbc', 'ttp'] as const;

/** Control characters: C0 (up to U+001F) and DEL (U+007F). */
const LAST_C0_CONTROL = 0x1f;
const DELETE = 0x7f;

/** False for control characters (newlines, NUL…); letters of any script are printable. */
const isPrintable = (character: string): boolean => {
  const code = character.codePointAt(0) ?? 0;
  return code > LAST_C0_CONTROL && code !== DELETE;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const cleanText = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  // UTF-16 units: surrogate halves (emoji, rare scripts) are above the control range, so they rejoin intact.
  const cleaned = value.split('').filter(isPrintable).join('').trim().slice(0, max);
  return cleaned === '' ? null : cleaned;
};

// Where a query or fragment starts. Matches "?" in "/a?b=1" and "#" in "/a#top"; nothing in "/a/b".
// https://regex101.com/?flavor=javascript&regex=%5B%3F%23%5D&testString=%2Fa%3Fb%3D1
const QUERY_OR_FRAGMENT = /[?#]/;

/** "/ar/products/shirt?utm_source=x#top" → "/ar/products/shirt"; anything that is not a path is dropped. */
const landingPathOf = (value: unknown): string | null => {
  const text = cleanText(value, MAX_VALUE_LENGTH);
  if (!text?.startsWith('/') || text.startsWith('//')) return null;
  return text.split(QUERY_OR_FRAGMENT)[0] ?? null;
};

/** A bare host name ("m.facebook.com"), from a host or a full URL; anything else dropped. */
const referrerHostOf = (value: unknown): string | null => {
  const text = cleanText(value, MAX_VALUE_LENGTH);
  if (!text) return null;
  try {
    const host = new URL(text.includes('://') ? text : `https://${text}`).hostname.toLowerCase();
    return host && host.length <= MAX_HOST_LENGTH ? host : null;
  } catch {
    return null;
  }
};

/** An ISO time not in the future (small clock drift allowed), else dropped. */
const touchTimeOf = (value: unknown, now: Date): string | null => {
  const text = cleanText(value, MAX_VALUE_LENGTH);
  if (!text) return null;
  const time = new Date(text);
  return Number.isNaN(time.getTime()) || time.getTime() > now.getTime() + CLOCK_DRIFT_MS ? null : time.toISOString();
};

const valueOf = (key: TouchKey, raw: unknown, now: Date): string | null => {
  if (key === 'landing_path') return landingPathOf(raw);
  if (key === 'referrer_host') return referrerHostOf(raw);
  if (key === 'at') return touchTimeOf(raw, now);
  return cleanText(raw, CLICK_IDS.has(key) ? MAX_CLICK_ID_LENGTH : MAX_VALUE_LENGTH);
};

export const sanitizeTouch = (input: unknown, now: Date = new Date()): SanitizedTouch => {
  if (!isRecord(input)) return {};
  return Object.fromEntries(
    TOUCH_KEYS.flatMap((key) => {
      const value = valueOf(key, input[key], now);
      return value === null ? [] : [[key, value]];
    }),
  ) as SanitizedTouch;
};

const hasCampaignData = (touch: SanitizedTouch): boolean => Object.keys(touch).some((key) => key !== 'at');

/**
 * Null when nothing usable came (no attribution row is written then). A
 * missing last touch falls back to the first, and the reverse: one visit
 * is both.
 */
export const sanitizeAttribution = (input: unknown, adsConsent: boolean, now: Date = new Date()): SanitizedAttribution | null => {
  if (!isRecord(input)) return null;
  const first = sanitizeTouch(input.firstTouch, now);
  const last = sanitizeTouch(input.lastTouch, now);
  const browserIds = Object.fromEntries(BROWSER_ID_KEYS.map((key) => [key, adsConsent ? cleanText(input[key], MAX_CLICK_ID_LENGTH) : null])) as SanitizedAttribution['browserIds'];
  const hasIds = Object.values(browserIds).some((value) => value !== null);
  if (!hasCampaignData(first) && !hasCampaignData(last) && !hasIds) return null;
  return { firstTouch: hasCampaignData(first) ? first : last, lastTouch: hasCampaignData(last) ? last : first, browserIds };
};
