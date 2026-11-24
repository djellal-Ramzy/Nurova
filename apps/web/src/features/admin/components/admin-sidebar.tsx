'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { LIVE_NAV, MODULE_ICONS, MODULES_NAV, plannedNavFor, type AdminNavItem } from '../navigation';
import { UserMenu } from './user-menu';

const LOGO_HEIGHT = 28;
const SYMBOL_HEIGHT = 24;

const isActivePath =(pathname: string, href: string, exact: boolean): boolean =>
  exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

export const AdminSidebar = (): ReactNode => {
  const { locale, direction, t } = useI18n();
  const user = useCurrentUser();
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const adminHref = (path: string): string => localizePath(locale, `/admin${path}`);
  const closeOnMobile = (): void => setOpenMobile(false);

  const renderItem = (item: AdminNavItem): ReactNode => {
    const href = adminHref(item.path);
    const Icon = item.icon;
    const label = item.label(t.admin);
    return (
      <SidebarMenuItem key={item.key}>
        <SidebarMenuButton
          render={<Link href={href} onClick={closeOnMobile} />}
          isActive={isActivePath(pathname, href, !item.path)}
          tooltip={label}
        >
          <Icon aria-hidden />
          <span>{label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  };

  const visibleLive = LIVE_NAV.filter((item) => hasPermission(user, ...item.permissions));
  const workspace = visibleLive.filter((item) => item.key === 'overview');
  const team = visibleLive.filter((item) => item.key !== 'overview');
  const planned = plannedNavFor(user.permissions);

  return (
    <Sidebar side={direction === 'rtl' ? 'right' : 'left'} collapsible="icon" dir={direction}>
      <SidebarHeader className="h-14 justify-center px-4 group-data-[collapsible=icon]:px-2">
        {/* Full lockup when open; the symbol alone when the sidebar collapses to icons. */}
        <LogoLink href={adminHref('')} label={t.admin.brand} size={LOGO_HEIGHT} className="group-data-[collapsible=icon]:hidden" />
        <LogoLink
          href={adminHref('')}
          label={t.admin.brand}
          variant="symbol"
          size={SYMBOL_HEIGHT}
          className="hidden self-center group-data-[collapsible=icon]:inline-flex"
        />
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t.admin.nav.workspace}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>{workspace.map(renderItem)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {team.length ? (
          <SidebarGroup>
            <SidebarGroupLabel>{t.admin.nav.team}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>{team.map(renderItem)}</SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : null}

        <SidebarGroup>
          <SidebarGroupLabel>{t.admin.nav.store}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {renderItem(MODULES_NAV)}
              {planned.map((key) => {
                const href = adminHref(`/modules/${key}`);
                const Icon = MODULE_ICONS[key];
                const label = t.admin.modules.items[key].name;
                return (
                  <SidebarMenuItem key={key}>
                    <SidebarMenuButton
                      render={<Link href={href} onClick={closeOnMobile} />}
                      isActive={pathname === href}
                      tooltip={`${label} · ${t.admin.modules.planned}`}
                      className="text-muted-foreground"
                    >
                      <Icon aria-hidden />
                      <span>{label}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge
                      aria-label={t.admin.modules.planned}
                      className="size-1.5 min-w-0 rounded-full bg-line-strong p-0"
                    />
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <UserMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
};
