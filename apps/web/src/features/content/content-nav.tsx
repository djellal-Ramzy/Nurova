'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';

const AREAS = [
  { key: 'home', path: '/admin/content/home' },
  { key: 'pages', path: '/admin/content/pages' },
] as const;

/** Switches between the homepage sections and the store pages; the current area is marked for assistive tech too. */
export const ContentNav = (): ReactNode => {
  const { locale, t } = useI18n();
  const pathname = usePathname();
  const copy = t.admin.content;

  return (
    <nav aria-label={copy.title} className="mb-6 flex gap-1 border-b">
      {AREAS.map(({ key, path }) => {
        const href = localizePath(locale, path);
        const current = pathname.startsWith(href);
        return (
          <Link
            key={key}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              '-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium transition-colors',
              current ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {copy.tabs[key]}
          </Link>
        );
      })}
    </nav>
  );
};
