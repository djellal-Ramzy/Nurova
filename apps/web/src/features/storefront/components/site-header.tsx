import { PackageSearchIcon, SearchIcon, UserRoundIcon } from 'lucide-react';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { LanguageSwitcher } from '@/components/i18n/language-switcher';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { buttonVariants } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { STOREFRONT_FEATURES } from '@/config/capabilities';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { CartButton } from '@/features/cart/components/cart-button';
import { cn } from '@/lib/utils';
import { MobileNav } from './mobile-nav';
import { StoreNavLinks } from './store-nav-links';

type SiteHeaderProps = { locale: Locale; t: Dictionary };

/** The header logo: horizontal lockup at 28px, the symbol alone below 480px (design system rule). */
const HEADER_LOGO_HEIGHT = 28;

/**
 * A plain GET form onto the shop's own `q` parameter: works before hydration
 * and without JavaScript, and the results page is shareable.
 */
const HeaderSearch = ({ locale, t, id, className }: SiteHeaderProps & { id: string; className?: string }): ReactNode => (
  <form action={localizePath(locale, '/shop')} method="get" role="search" className={cn('flex min-w-0', className)}>
    <label htmlFor={id} className="sr-only">
      {t.shop.search}
    </label>
    <input
      id={id}
      type="search"
      name="q"
      placeholder={t.shop.search}
      className="h-10 min-w-0 flex-1 rounded-s-full border-0 bg-white px-4 text-sm text-[#0f1111] placeholder:text-[#565959] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dawn"
    />
    <button
      type="submit"
      aria-label={t.shop.searchAction}
      className="flex h-10 w-12 shrink-0 items-center justify-center rounded-e-full bg-dawn text-on-dawn transition-colors hover:bg-buy-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dawn"
    >
      <SearchIcon aria-hidden className="size-5" />
    </button>
  </form>
);

/**
 * Two navy bands (design system: nav-deep header over a squid-ink category bar).
 * `dark` scopes the dark token set to the header, so every button, menu trigger
 * and the logo inside it switch to their on-dark styles without per-component overrides.
 */
export const SiteHeader = ({ locale, t }: SiteHeaderProps): ReactNode => {
  const iconLink = buttonVariants({ variant: 'ghost', size: 'icon' });
  return (
    <header className="dark sticky top-0 z-40 text-foreground">
      <div className="bg-nav-deep">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <LogoLink href={localizePath(locale, '/')} label={t.common.home} size={HEADER_LOGO_HEIGHT} collapseOnMobile />

          {STOREFRONT_FEATURES.search ? <HeaderSearch locale={locale} t={t} id="header-search" className="hidden max-w-2xl flex-1 md:flex" /> : null}

          <div className="ms-auto flex items-center gap-1">
            <div className="hidden sm:block">
              <Suspense fallback={<span className="block size-9" />}>
                <LanguageSwitcher />
              </Suspense>
            </div>
            <ThemeToggle />
            <Tooltip>
              <TooltipTrigger render={<Link href={localizePath(locale, '/track-order')} aria-label={t.nav.trackOrder} className={iconLink} />}>
                <PackageSearchIcon />
              </TooltipTrigger>
              <TooltipContent>{t.nav.trackOrder}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<Link href={localizePath(locale, '/account')} aria-label={t.customer.account} className={iconLink} />}>
                <UserRoundIcon />
              </TooltipTrigger>
              <TooltipContent>{t.customer.account}</TooltipContent>
            </Tooltip>
            <CartButton />
            <MobileNav />
          </div>
        </div>
        {STOREFRONT_FEATURES.search ? (
          <div className="px-4 pb-3 md:hidden">
            <HeaderSearch locale={locale} t={t} id="header-search-mobile" />
          </div>
        ) : null}
      </div>

      <nav aria-label={t.nav.primary} className="hidden bg-squid-ink md:block">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          {/* They read the address: on dynamic pages (a product, a category) it is known only at request time. */}
          <Suspense fallback={<span className="block h-10" />}>
            <StoreNavLinks />
          </Suspense>
        </div>
      </nav>
    </header>
  );
};
