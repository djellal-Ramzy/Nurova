import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { AccountOrderScreen } from '@/features/orders/components/account-order-screen';

type AccountOrderParams = { params: Promise<{ lang: string; number: string }> };

/** One order of the signed-in customer (read with their session, in the browser). */
export default function AccountOrderPage(props: AccountOrderParams): ReactNode {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <AccountOrder {...props} />
    </Suspense>
  );
}

const AccountOrder = async ({ params }: AccountOrderParams): Promise<ReactNode> => {
  const { number } = await params;
  return <AccountOrderScreen orderNumber={decodeURIComponent(number)} />;
};
