import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { orderCookieName } from '@/features/checkout/order-completion';
import { AskPhoneScreen, GuestOrderScreen } from '@/features/orders/components/guest-order-screen';
import { fetchGuestOrder } from '@/features/orders/guest-order-api';
import { resolveGuestOrder } from '@/features/orders/model';
import { DEFAULT_LOCALE, isLocale } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';

type OrderParams = { params: Promise<{ lang: string; number: string }> };

export const generateMetadata = async ({ params }: OrderParams): Promise<Metadata> => {
  const { lang, number } = await params;
  const t = getDictionary(isLocale(lang) ? lang : DEFAULT_LOCALE);
  // Personal: never indexed.
  return { title: t.orderPage.title.replace('{number}', decodeURIComponent(number)), robots: { index: false, follow: false } };
};

/** A guest's order page: its access token lives in this device's httpOnly cookie and is used only on the server. */
export default function GuestOrderPage(props: OrderParams): ReactNode {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <GuestOrder {...props} />
      </Suspense>
    </div>
  );
}

const GuestOrder = async ({ params }: OrderParams): Promise<ReactNode> => {
  const { number } = await params;
  const orderNumber = decodeURIComponent(number);
  const token = (await cookies()).get(orderCookieName(orderNumber))?.value;
  const state = await resolveGuestOrder(token, (value) => fetchGuestOrder(orderNumber, value));
  return state.kind === 'order' ? <GuestOrderScreen view={state.view} /> : <AskPhoneScreen orderNumber={orderNumber} />;
};
