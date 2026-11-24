import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { UnavailableScreen, unavailableMetadata } from '@/features/storefront/unavailable-pages';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/**
 * Catalogue listing. Awaiting a public catalogue endpoint: the only products
 * route (GET /api/products) requires a staff token and currently fails with
 * a 500 (docs/architecture/FRONTEND.md, "Backend gaps").
 */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return unavailableMetadata('catalog', t);
};

export default async function ShopPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return <UnavailableScreen feature="catalog" locale={locale} t={t} />;
}
