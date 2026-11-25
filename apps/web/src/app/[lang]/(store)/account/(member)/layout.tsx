import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AccountGate } from '@/features/customer-account/components/account-gate';
import { AccountNav } from '@/features/customer-account/components/account-nav';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** The signed-in customer area: personal, never indexed. */
export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.customer.account, robots: { index: false, follow: false } };
};

export default function MemberLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6">
      <AccountGate>
        <AccountNav />
        <div className="mt-8">{children}</div>
      </AccountGate>
    </div>
  );
}
