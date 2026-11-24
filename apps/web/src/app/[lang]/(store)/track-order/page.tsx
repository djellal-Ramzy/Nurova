import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { UnavailableScreen, unavailableMetadata } from '@/features/storefront/unavailable-pages';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Order tracking. Awaiting an order-lookup endpoint and its verification mechanism. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return unavailableMetadata('orderTracking', t);
};

export default async function TrackOrderPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return <UnavailableScreen feature="orderTracking" locale={locale} t={t} />;
}
