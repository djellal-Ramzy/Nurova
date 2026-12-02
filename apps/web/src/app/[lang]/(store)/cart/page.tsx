import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CartScreen } from '@/features/cart/components/cart-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  // A cart is personal: never indexed.
  return { title: t.cart.title, robots: { index: false, follow: false } };
};

/** The cart page: the cart itself lives in the browser (its cookie) and is read from the API there. */
export default async function CartPage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6">
      <h1 className="type-h1">{t.cart.title}</h1>
      <CartScreen />
    </div>
  );
}
