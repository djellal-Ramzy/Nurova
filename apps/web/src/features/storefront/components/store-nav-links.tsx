'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { PRIMARY_LINKS } from '../navigation';

type StoreNavLinksProps = {
  orientation?: 'horizontal' | 'vertical';
  onNavigate?: () => void;
};

/** Primary links with the current page marked by a `primary` underline (the selection colour). */
export const StoreNavLinks = ({ orientation = 'horizontal', onNavigate }: StoreNavLinksProps): ReactNode => {
  const { locale, t } = useI18n();
  const pathname = usePathname();

  return (
    <ul className={cn('flex', orientation === 'horizontal' ? 'items-center gap-1' : 'flex-col gap-1')}>
      {PRIMARY_LINKS.map((link) => {
        const href = localizePath(locale, link.path);
        const isCurrent = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <li key={link.path}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={isCurrent ? 'page' : undefined}
              className={cn(
                'relative block rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                'aria-[current=page]:text-foreground',
                orientation === 'horizontal' &&
                  'after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:scale-x-0 after:rounded-full after:bg-primary after:transition-transform aria-[current=page]:after:scale-x-100',
                orientation === 'vertical' && 'py-3 text-base aria-[current=page]:bg-muted',
              )}
            >
              {link.label(t.nav)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
};
