import { PackageSearchIcon, ShoppingBagIcon, UserRoundIcon } from 'lucide-react';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { LanguageSwitcher } from '@/components/i18n/language-switcher';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { buttonVariants } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { MobileNav } from './mobile-nav';
import { StoreNavLinks } from './store-nav-links';

type SiteHeaderProps = { locale: Locale; t: Dictionary };

/** The header logo: horizontal lockup at 28px, the symbol alone below 480px (design system rule). */
const HEADER_LOGO_HEIGHT = 28;

export const SiteHeader = ({ locale, t }: SiteHeaderProps): ReactNode => (
  <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md supports-backdrop-filter:bg-background/70">
    <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
      <LogoLink href={localizePath(locale, '/')} label={t.common.home} size={HEADER_LOGO_HEIGHT} collapseOnMobile />

      <nav aria-label={t.nav.primary} className="ms-6 hidden md:block">
        {/* They read the address: on dynamic pages (a product, a category) it is known only at request time. */}
        <Suspense fallback={<span className="block h-9 w-72" />}>
          <StoreNavLinks />
        </Suspense>
      </nav>

      <div className="ms-auto flex items-center gap-1">
        <div className="hidden sm:block">
          <Suspense fallback={<span className="block size-9" />}>
            <LanguageSwitcher />
          </Suspense>
        </div>
        <ThemeToggle />
        <Tooltip>
          <TooltipTrigger
            render={
              <Link
                href={localizePath(locale, '/track-order')}
                aria-label={t.nav.trackOrder}
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              />
            }
          >
            <PackageSearchIcon />
          </TooltipTrigger>
          <TooltipContent>{t.nav.trackOrder}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Link
                href={localizePath(locale, '/cart')}
                aria-label={t.unavailable.cartTitle}
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              />
            }
          >
            <ShoppingBagIcon />
          </TooltipTrigger>
          <TooltipContent>{t.unavailable.cartTitle}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Link
                href={localizePath(locale, '/account')}
                aria-label={t.customer.account}
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              />
            }
          >
            <UserRoundIcon />
          </TooltipTrigger>
          <TooltipContent>{t.customer.account}</TooltipContent>
        </Tooltip>
        <MobileNav />
      </div>
    </div>
  </header>
);
