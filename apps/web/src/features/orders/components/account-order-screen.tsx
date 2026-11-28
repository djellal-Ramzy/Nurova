'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { cancelAccountOrder, getAccountOrder } from '../orders-client';
import { OrderDetails } from './order-details';

/** One of the signed-in account's orders (the account area's gate has already checked the session). */
export const AccountOrderScreen = ({ orderNumber }: { orderNumber: string }): ReactNode => {
  const { locale, t } = useI18n();
  const order = useQuery({ queryKey: ['customer', 'order', orderNumber], queryFn: () => getAccountOrder(orderNumber) });
  const back = (
    <Link href={localizePath(locale, '/account/orders')} className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon aria-hidden className="size-4 rtl:rotate-180" />
      {t.orderPage.backToOrders}
    </Link>
  );

  if (order.isPending) return <Spinner />;
  if (order.error) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <FormMessage tone="error">{errorMessage(order.error, t.errors)}</FormMessage>
      </div>
    );
  }
  return <OrderDetails initialView={order.data} header={back} cancel={(reason) => cancelAccountOrder(orderNumber, reason)} />;
};
