'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, type ReactNode } from 'react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { isPlannedModuleKey } from '@/config/capabilities';
import { localizePath } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { useI18n } from '@/i18n/i18n-provider';
import { ACCOUNT_NAV, LIVE_NAV, MODULES_NAV } from '../navigation';

type Crumb = { label: string; href: string };

const SECTION_ITEMS = [...LIVE_NAV, ACCOUNT_NAV, MODULES_NAV];

/** Crumbs below the "Back office" root, from the path segments after /{lang}/admin. */
const crumbsFor = (segments: readonly string[], base: string, t: Dictionary): Crumb[] => {
  const [section, child] = segments;
  if (!section) return [{ label: t.admin.nav.overview, href: base }];
  const item = SECTION_ITEMS.find((candidate) => candidate.path === `/${section}`);
  if (!item) return [];
  const crumbs: Crumb[] = [{ label: item.label(t.admin), href: `${base}/${section}` }];
  if (child && isPlannedModuleKey(child)) {
    crumbs.push({ label: t.admin.modules.items[child].name, href: `${base}/${section}/${child}` });
  }
  return crumbs;
};

export const AdminBreadcrumbs = (): ReactNode => {
  const pathname = usePathname();
  const { locale, t } = useI18n();
  const base = localizePath(locale, '/admin');
  const segments = pathname.slice(base.length).split('/').filter(Boolean);
  const crumbs = crumbsFor(segments, base, t);

  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem className="hidden sm:inline-flex">
          <BreadcrumbLink render={<Link href={base} />}>{t.admin.breadcrumbRoot}</BreadcrumbLink>
        </BreadcrumbItem>
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <Fragment key={crumb.href}>
              <BreadcrumbSeparator className={index ? undefined : 'hidden sm:inline-flex'} />
              <BreadcrumbItem>
                {isLast ? (
                  <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink render={<Link href={crumb.href} />}>{crumb.label}</BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
};
