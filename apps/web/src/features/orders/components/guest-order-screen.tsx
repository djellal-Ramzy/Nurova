'use client';

import type { OrderPublicView } from '@nuvora/contracts';
import { PackageSearchIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { trackPath } from '../model';
import { cancelGuestOrder } from '../orders-client';
import { OrderDetails } from './order-details';

/** A guest's order, read on the server with this device's order cookie. */
export const GuestOrderScreen = ({ view }: { view: OrderPublicView }): ReactNode => {
  const { locale } = useI18n();
  return <OrderDetails initialView={view} cancel={(reason) => cancelGuestOrder(locale, view.orderNumber, reason)} />;
};

/** No usable cookie on this device: the visitor confirms with the order's phone number (tracking). */
export const AskPhoneScreen = ({ orderNumber }: { orderNumber: string }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.orderPage.askPhone;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-10 text-center">
      <PackageSearchIcon aria-hidden className="size-12 text-muted-foreground" />
      <h1 className="type-h2">{copy.title}</h1>
      <p className="text-muted-foreground text-pretty">{copy.body}</p>
      <Link href={localizePath(locale, trackPath(orderNumber))} className={buttonVariants({ size: 'lg' })}>{copy.action}</Link>
    </div>
  );
};
