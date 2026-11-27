'use client';

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { readCustomerCsrfToken } from '@/features/customer-auth/session/customer-csrf';
import { customerSessionStore, restoreCustomerSession } from '@/features/customer-auth/session/customer-session-store';
import { useI18n } from '@/i18n/i18n-provider';
import { claimCart, getCart } from '../cart-client';
import { setCart } from '../cart-store';

const GUEST = 'guest';

/**
 * Keeps the shared cart current on every storefront page: the guest cart,
 * or, once a customer is signed in, their account cart with the guest cart
 * merged into it (claim). A signed-in customer's session is restored only
 * when its readable cookie says one exists, so visitors cost no request.
 */
export const CartSync = (): ReactNode => {
  const { locale } = useI18n();
  const session = useSyncExternalStore(customerSessionStore.subscribe, customerSessionStore.getSnapshot, customerSessionStore.getServerSnapshot);
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (session.status === 'unknown' && readCustomerCsrfToken(document.cookie)) void restoreCustomerSession();
  }, [session.status]);

  useEffect(() => {
    const restoring = session.status === 'unknown' && readCustomerCsrfToken(document.cookie) !== null;
    if (restoring) return;
    const owner = session.status === 'authenticated' ? session.customer.id : GUEST;
    if (loadedFor.current === owner) return;
    loadedFor.current = owner;
    const load = async (): Promise<void> => {
      try {
        setCart(owner === GUEST ? await getCart(locale) : await claimCart(locale));
      } catch {
        // A cart that cannot load now shows as empty here; the cart page reports errors.
      }
    };
    void load();
  }, [session, locale]);

  return null;
};
