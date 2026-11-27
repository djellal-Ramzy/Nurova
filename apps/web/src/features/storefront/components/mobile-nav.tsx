'use client';

import { MenuIcon, PackageSearchIcon } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useState, type ReactNode } from 'react';
import { LanguageSwitcher } from '@/components/i18n/language-switcher';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { StoreNavLinks } from './store-nav-links';

/** Below md the primary links move into a sheet that opens from the reading-end side. */
export const MobileNav = (): ReactNode => {
  const { locale, direction, t } = useI18n();
  const [open, setOpen] = useState(false);
  const close = (): void => setOpen(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={<Button variant="ghost" size="icon" className="md:hidden" aria-label={t.common.openMenu} />}
      >
        <MenuIcon />
      </SheetTrigger>
      <SheetContent side={direction === 'rtl' ? 'left' : 'right'} className="w-80">
        <SheetHeader>
          <SheetTitle>{t.nav.primary}</SheetTitle>
        </SheetHeader>
        <nav aria-label={t.nav.primary} className="px-4">
          <Suspense>
            <StoreNavLinks orientation="vertical" onNavigate={close} />
          </Suspense>
        </nav>
        <Separator />
        <div className="flex flex-col items-start gap-3 px-4">
          <Link
            href={localizePath(locale, '/track-order')}
            onClick={close}
            className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <PackageSearchIcon aria-hidden className="size-4" />
            {t.nav.trackOrder}
          </Link>
          <Suspense>
            <LanguageSwitcher variant="outline" align="start" />
          </Suspense>
        </div>
      </SheetContent>
    </Sheet>
  );
};
