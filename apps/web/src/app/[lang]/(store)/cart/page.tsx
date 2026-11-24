import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { UnavailableScreen, unavailableMetadata } from '@/features/storefront/unavailable-pages';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Guest cart. Awaiting the cart API (carts / cart_items exist in the schema, no module). */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return unavailableMetadata('cart', t);
};

export default async function CartPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return <UnavailableScreen feature="cart" locale={locale} t={t} />;
}
