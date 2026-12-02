import type { AttributionTouches, CheckoutConsent } from '@nuvora/contracts';

/**
 * Ad attribution in the browser (task G1). The proxy notes where a visitor
 * came from when they land with campaign parameters: the first touch once
 * (never overwritten), the last touch every time. Checkout sends both; the
 * API sanitises them again and stores what it keeps with the order.
 * Only campaign data is kept here: no personal data, no ad-pixel ids.
 */

export const FIRST_TOUCH_COOKIE = 'nv_ft';
export const LAST_TOUCH_COOKIE = 'nv_lt';
/** Set by a consent banner: {"ads":true|false}. Absent means no ads consent. */
export const CONSENT_COOKIE = 'nv_consent';
/** How long a touch is remembered (a typical ad attribution window). */
const TOUCH_MAX_AGE_DAYS = 90;
const SECONDS_PER_DAY = 86_400;
export const TOUCH_MAX_AGE_SECONDS = TOUCH_MAX_AGE_DAYS * SECONDS_PER_DAY;
/** Browser ids written by ad pixels; sent only with ads consent. */
export const AD_PIXEL_COOKIES = { fbp: '_fbp', fbc: '_fbc', ttp: '_ttp' } as const;

const CAMPAIGN_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid'] as const;
type CampaignParam = (typeof CAMPAIGN_PARAMS)[number];

export type Touch = Partial<Record<CampaignParam | 'landing_path' | 'referrer_host' | 'at', string>>;

const MAX_VALUE_LENGTH = 200;
const MAX_CLICK_ID_LENGTH = 500;
const CLICK_IDS: ReadonlySet<CampaignParam> = new Set(['fbclid', 'gclid', 'ttclid']);

/** Another site's host, or null for our own pages and missing or invalid referrers. */
const externalReferrerHost = (referrer: string | null, ownHost: string): string | null => {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    return host && host !== ownHost.toLowerCase() ? host : null;
  } catch {
    return null;
  }
};

/**
 * The touch this request carries, or null when it carries none: campaign
 * parameters in the URL, or (for a visitor seen for the first time) an
 * external referrer.
 */
export const touchFromRequest = (url: URL, referrer: string | null, hasFirstTouch: boolean, now: Date): Touch | null => {
  const campaign = CAMPAIGN_PARAMS.flatMap((param) => {
    const value = url.searchParams.get(param)?.trim();
    return value ? [[param, value.slice(0, CLICK_IDS.has(param) ? MAX_CLICK_ID_LENGTH : MAX_VALUE_LENGTH)] as const] : [];
  });
  const referrerHost = externalReferrerHost(referrer, url.hostname);
  if (campaign.length === 0 && (hasFirstTouch || !referrerHost)) return null;
  return {
    ...Object.fromEntries(campaign),
    landing_path: url.pathname.slice(0, MAX_VALUE_LENGTH),
    ...(referrerHost ? { referrer_host: referrerHost } : {}),
    at: now.toISOString(),
  };
};

export const encodeTouch = (touch: Touch): string => encodeURIComponent(JSON.stringify(touch));

/** A stored touch, or undefined when absent or unreadable (the API checks it again anyway). */
export const decodeTouch = (value: string | undefined): Touch | undefined => {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(value));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Touch) : undefined;
  } catch {
    return undefined;
  }
};

/** Ads consent from the banner's cookie; anything unreadable means no. */
export const adsConsentOf = (value: string | undefined): boolean => {
  if (!value) return false;
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(value));
    return typeof parsed === 'object' && parsed !== null && (parsed as { ads?: unknown }).ads === true;
  } catch {
    return false;
  }
};

/** A cookie value decoded, or null when its encoding is broken. */
const decodedOrNull = (value: string): string | null => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

/** "a=1; b=2" → Map { a → "1", b → "2" } (values left encoded). */
const cookiesOf = (header: string): Map<string, string> =>
  new Map(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf('=');
        return [separator === -1 ? part : part.slice(0, separator), separator === -1 ? '' : part.slice(separator + 1)] as const;
      }),
  );

/**
 * What checkout sends with the order, from the browser's cookies: both
 * touches when present, ad-pixel ids only with ads consent, and the
 * consent itself only when the visitor answered the banner.
 */
export const checkoutAttribution = (cookieHeader: string): { attribution?: AttributionTouches; consent?: CheckoutConsent } => {
  const cookies = cookiesOf(cookieHeader);
  const firstTouch = decodeTouch(cookies.get(FIRST_TOUCH_COOKIE));
  const lastTouch = decodeTouch(cookies.get(LAST_TOUCH_COOKIE));
  const answered = cookies.has(CONSENT_COOKIE);
  const ads = adsConsentOf(cookies.get(CONSENT_COOKIE));
  const pixelIds = ads
    ? Object.fromEntries(Object.entries(AD_PIXEL_COOKIES).flatMap(([key, name]) => {
        const value = cookies.get(name);
        const decoded = value ? decodedOrNull(value) : null;
        return decoded ? [[key, decoded]] : [];
      }))
    : {};
  const attribution: AttributionTouches = { ...(firstTouch ? { firstTouch } : {}), ...(lastTouch ? { lastTouch } : {}), ...pixelIds };
  return { ...(Object.keys(attribution).length > 0 ? { attribution } : {}), ...(answered ? { consent: { ads } } : {}) };
};
