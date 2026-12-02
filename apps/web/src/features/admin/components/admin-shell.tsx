'use client';

import type { ReactNode } from 'react';
import { LanguageSwitcher } from '@/components/i18n/language-switcher';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { Separator } from '@/components/ui/separator';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AuthGate } from '@/features/auth/components/auth-gate';
import { useI18n } from '@/i18n/i18n-provider';
import { AdminQueryProvider } from '../query-provider';
import { AdminBreadcrumbs } from './admin-breadcrumbs';
import { AdminSidebar } from './admin-sidebar';

/** Back-office frame: session gate, sidebar navigation, sticky header with breadcrumbs. */
export const AdminShell = ({ children }: { children: ReactNode }): ReactNode => {
  const { t } = useI18n();
  return (
    <AdminQueryProvider>
      <AuthGate>
        <SidebarProvider>
          <AdminSidebar />
          <SidebarInset className="min-w-0 bg-background">
            <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur">
              <SidebarTrigger aria-label={t.common.openMenu} className="-ms-1" />
              <Separator orientation="vertical" className="me-2 data-[orientation=vertical]:h-4" />
              <AdminBreadcrumbs />
              <div className="ms-auto flex items-center gap-1">
                <LanguageSwitcher />
                <ThemeToggle />
              </div>
            </header>
            <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
              {children}
            </main>
          </SidebarInset>
        </SidebarProvider>
      </AuthGate>
    </AdminQueryProvider>
  );
};
