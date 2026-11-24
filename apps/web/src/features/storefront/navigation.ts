import type { Dictionary } from '@/i18n/dictionaries';

type NavCopy = Dictionary['nav'];

export type StoreLink = { path: string; label: (nav: NavCopy) => string };

/** Main storefront navigation, shared by the desktop header and the mobile menu. */
export const PRIMARY_LINKS: readonly StoreLink[] = [
  { path: '/shop', label: (nav) => nav.shop },
  { path: '/about', label: (nav) => nav.about },
  { path: '/faq', label: (nav) => nav.faq },
  { path: '/contact', label: (nav) => nav.contact },
];

export const FOOTER_GROUPS: ReadonlyArray<{
  heading: (footer: Dictionary['footer']) => string;
  links: readonly StoreLink[];
}> = [
  {
    heading: (footer) => footer.storeHeading,
    links: [
      { path: '/shop', label: (nav) => nav.shop },
      { path: '/about', label: (nav) => nav.about },
      { path: '/track-order', label: (nav) => nav.trackOrder },
    ],
  },
  {
    heading: (footer) => footer.helpHeading,
    links: [
      { path: '/faq', label: (nav) => nav.faq },
      { path: '/delivery-returns', label: (nav) => nav.deliveryReturns },
      { path: '/contact', label: (nav) => nav.contact },
    ],
  },
  {
    heading: (footer) => footer.legalHeading,
    links: [
      { path: '/terms', label: (nav) => nav.terms },
      { path: '/privacy', label: (nav) => nav.privacy },
      { path: '/login', label: (nav) => nav.staffAccess },
    ],
  },
];
