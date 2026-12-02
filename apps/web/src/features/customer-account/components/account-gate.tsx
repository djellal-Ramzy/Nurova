'use client';

import type { CustomerProfileResponse } from '@nuvora/contracts';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { createAdminQueryClient } from '@/features/admin/query-provider';
import { restoreCustomerSession } from '@/features/customer-auth/session/customer-session-store';
import { useCustomerSession } from '@/features/customer-auth/use-customer-session';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { QueryClientProvider } from '@tanstack/react-query';

/**
 * Account pages render only for a signed-in customer who completed the
 * welcome screen. The session is restored from the refresh cookie on first
 * load; without one the visitor goes to the sign-in page.
 */
export const AccountGate = ({ children }: { children: ReactNode }): ReactNode => {
  const { locale, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const session = useCustomerSession();
  const [client] = useState(createAdminQueryClient);

  useEffect(() => {
    if (session.status === 'unknown') void restoreCustomerSession();
    if (session.status === 'anonymous') router.replace(localizePath(locale, '/sign-in'));
    if (session.status === 'authenticated' && !session.customer.onboardingComplete) router.replace(localizePath(locale, '/account/welcome'));
  }, [session, router, locale, pathname]);

  if (session.status !== 'authenticated' || !session.customer.onboardingComplete) {
    return (
      <p className="flex items-center gap-2 px-4 py-16 text-sm text-muted-foreground" aria-live="polite">
        <Spinner /> {t.customer.accountArea.loading}
      </p>
    );
  }
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

/** The signed-in customer. Only call below <AccountGate>. */
export const useCustomer = (): CustomerProfileResponse => {
  const session = useCustomerSession();
  if (session.status !== 'authenticated') throw new Error('useCustomer must be used inside <AccountGate>');
  return session.customer;
};
