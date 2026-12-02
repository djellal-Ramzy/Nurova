import type { CatalogueStatus, IntegrationMode } from '@nuvora/contracts';

/** api_family of a provider whose documentation has not been reviewed: manual connections only. */
export const NO_FAMILY = 'none';

/** First providers to integrate (spec §8.10) and the rest of the initial catalogue. */
const PRIORITY = 1;
const ADDITIONAL = 2;
type Priority = typeof PRIORITY | typeof ADDITIONAL;

export type CatalogueEntry = {
  /** delivery_providers.code: stable, never reused. */
  readonly code: string;
  readonly name: string;
  readonly priority: Priority;
  readonly catalogueStatus: CatalogueStatus;
  /** How NUVORA would integrate once documented; "manual" when no API is known. */
  readonly integrationMode: IntegrationMode;
  /** The adapter family serving it. NO_FAMILY until its official docs are reviewed (task P0). */
  readonly apiFamily: string;
  /** The provider's own API host, from its reviewed docs only. */
  readonly baseUrl: string | null;
  /** Official site, only when confirmed. */
  readonly website: string | null;
};

const listed = (code: string, name: string, priority: Priority, options: Partial<Pick<CatalogueEntry, 'catalogueStatus' | 'integrationMode' | 'website'>> = {}): CatalogueEntry => ({
  code,
  name,
  priority,
  catalogueStatus: options.catalogueStatus ?? 'listed',
  integrationMode: options.integrationMode ?? 'direct',
  apiFamily: NO_FAMILY,
  baseUrl: null,
  website: options.website ?? null,
});

/**
 * The initial catalogue (spec §8.10, 27 Nov 2026). Every entry can be used
 * from day one through a manual connection. Leads in the comments come from
 * third-party integrator guides, NOT from official documentation: each is
 * confirmed or corrected by the provider's P0 review before any adapter or
 * family assignment is written here.
 *
 * Adding a provider later is one entry here (and an adapter if it has a
 * reviewed API). Orders, Checkout and the schema do not change.
 */
export const PROVIDER_CATALOGUE: readonly CatalogueEntry[] = [
  // Lead: own API; official developer docs at yalidine.app behind an account sign-in.
  listed('yalidine', 'Yalidine Express', PRIORITY, { catalogueStatus: 'docs_pending' }),
  // Lead: own API in two generations (legacy Procolis, newer platform).
  listed('zr_express', 'ZR Express', PRIORITY, { catalogueStatus: 'docs_pending' }),
  // Lead: own API, token authentication.
  listed('maystro', 'Maystro Delivery', PRIORITY, { catalogueStatus: 'docs_pending' }),
  // Lead: own API (not EcoTrack), token + account id, strict rate limits.
  listed('noest', 'NOEST Express', PRIORITY, { catalogueStatus: 'docs_pending' }),
  // Lead: none found; may share Yalidine's platform (not confirmed).
  listed('guepex', 'Guepex', PRIORITY),
  // No public API found (MYEMS web platform): manual unless EMS provides integration docs.
  listed('ems_champion', 'EMS Champion Post', PRIORITY, { integrationMode: 'manual', website: 'https://www.ems.dz' }),
  // Lead: none found; may relate to Yalidine (not confirmed).
  listed('yalitec', 'Yalitec', ADDITIONAL),
  // Lead: Procolis-style API like legacy ZR Express.
  listed('abex', 'Abex Express', ADDITIONAL),
  // Leads: EcoTrack platform carriers (DHD and Conexlog on their own hosts).
  listed('dhd', 'DHD Express', ADDITIONAL),
  listed('conexlog', 'Conexlog', ADDITIONAL),
  listed('rex_livraison', 'Rex Livraison', ADDITIONAL),
  listed('speed_delivery', 'Speed Delivery', ADDITIONAL),
  // No API lead found.
  listed('ecom_delivery', 'E.COM Delivery', ADDITIONAL, { integrationMode: 'manual' }),
  listed('zimou_express', 'Zimou Express', ADDITIONAL, { integrationMode: 'manual' }),
  listed('leopard_express', 'Leopard Express', ADDITIONAL, { integrationMode: 'manual' }),
  listed('colilog_express', 'Colilog Express', ADDITIONAL, { integrationMode: 'manual' }),
  listed('flash_delivery', 'Flash Delivery', ADDITIONAL, { integrationMode: 'manual' }),
  listed('easy_and_speed', 'Easy & Speed', ADDITIONAL, { integrationMode: 'manual' }),
  listed('we_can_services', 'We Can Services', ADDITIONAL, { integrationMode: 'manual' }),
  // Any carrier outside the catalogue: staff type its name on each shipment.
  listed('other_carrier', 'Other carrier', ADDITIONAL, { integrationMode: 'manual' }),
];
