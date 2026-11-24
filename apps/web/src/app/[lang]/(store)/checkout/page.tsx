import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { UnavailableScreen, unavailableMetadata } from '@/features/storefront/unavailable-pages';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/**
 * Guest checkout. Awaiting the checkout, delivery-option and payment-method
 * endpoints; no field, rule or option is guessed here.
 */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return unavailableMetadata('checkout', t);
};

export default async function CheckoutPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return <UnavailableScreen feature="checkout" locale={locale} t={t} />;
}
