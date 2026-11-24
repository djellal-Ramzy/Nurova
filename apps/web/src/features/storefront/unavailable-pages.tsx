import {
  PackageSearchIcon,
  ShoppingBagIcon,
  StoreIcon,
  TruckIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { StorefrontFeature } from '@/config/capabilities';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { FeatureUnavailable } from './components/feature-unavailable';

type UnavailableCopy = Dictionary['unavailable'];

type UnavailableScreen = {
  icon: LucideIcon;
  title: (copy: UnavailableCopy) => string;
  body: (copy: UnavailableCopy) => string;
};

/**
 * Pre-opening screens for storefront routes whose API is missing. The routes
 * exist now so navigation, links and SEO are final; each page swaps this
 * screen for its real implementation once its STOREFRONT_FEATURES flag flips.
 */
const SCREENS: Readonly<Record<StorefrontFeature, UnavailableScreen>> = {
  catalog: { icon: StoreIcon, title: (c) => c.catalogTitle, body: (c) => c.catalogBody },
  search: { icon: StoreIcon, title: (c) => c.catalogTitle, body: (c) => c.catalogBody },
  cart: { icon: ShoppingBagIcon, title: (c) => c.cartTitle, body: (c) => c.cartBody },
  checkout: { icon: TruckIcon, title: (c) => c.checkoutTitle, body: (c) => c.checkoutBody },
  orderTracking: { icon: PackageSearchIcon, title: (c) => c.trackTitle, body: (c) => c.trackBody },
};

export const unavailableMetadata = (feature: StorefrontFeature, t: Dictionary): Metadata => ({
  title: SCREENS[feature].title(t.unavailable),
  description: SCREENS[feature].body(t.unavailable),
  // Nothing to index until the feature opens.
  robots: { index: false, follow: true },
});

export const UnavailableScreen = ({
  feature,
  locale,
  t,
}: {
  feature: StorefrontFeature;
  locale: Locale;
  t: Dictionary;
}): ReactNode => {
  const screen = SCREENS[feature];
  return (
    <FeatureUnavailable
      icon={screen.icon}
      badge={t.unavailable.badge}
      title={screen.title(t.unavailable)}
      body={screen.body(t.unavailable)}
      action={{ href: `${localizePath(locale, '/')}#how-it-works`, label: t.unavailable.learnMore }}
    />
  );
};
