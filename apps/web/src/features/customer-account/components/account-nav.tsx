'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { customerSignOut } from '@/features/customer-auth/session/customer-session-store';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { useCustomer } from './account-gate';

const SECTIONS = [
  { path: '/account', key: 'profile' },
  { path: '/account/addresses', key: 'addresses' },
  { path: '/account/orders', key: 'orders' },
  { path: '/account/security', key: 'security' },
] as const;

export const AccountNav = (): ReactNode => {
  const { locale, t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const customer = useCustomer();
  const copy = t.customer.accountArea;

  const signOut = async (): Promise<void> => {
    await customerSignOut();
    router.replace(localizePath(locale, '/'));
  };

  return (
    <div className="flex flex-col gap-4 border-b pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="type-h1">{t.customer.account}</h1>
        <p className="mt-1 text-sm text-muted-foreground" dir="ltr">{customer.email}</p>
      </div>
      <nav aria-label={t.customer.account} className="flex flex-wrap items-center gap-1">
        {SECTIONS.map((section) => {
          const href = localizePath(locale, section.path);
          const active = pathname === href;
          return (
            <Link
              key={section.key}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cn('rounded-md px-3 py-1.5 text-sm', active ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground')}
            >
              {copy.nav[section.key]}
            </Link>
          );
        })}
        <Button type="button" variant="ghost" size="sm" onClick={() => void signOut()}>
          {copy.signOut}
        </Button>
      </nav>
    </div>
  );
};
