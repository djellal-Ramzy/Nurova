import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { LogoLink } from '@/components/brand/logo';
import { LanguageSwitcher } from '@/components/i18n/language-switcher';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { FOOTER_GROUPS } from '../navigation';

type SiteFooterProps = { locale: Locale; t: Dictionary; year: number };

/**
 * The footer sits on the brand-spruce ground in both themes (a marketing
 * ground), so it always uses the reversed logo and bone text. The `dark`
 * class re-themes the controls inside it to their dark-surface versions.
 */
export const SiteFooter = ({ locale, t, year }: SiteFooterProps): ReactNode => (
  <footer className="dark mt-24 border-t border-border bg-brand-spruce text-brand-bone">
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
      <div className="flex flex-col items-start gap-4">
        <LogoLink href={localizePath(locale, '/')} label={t.common.home} tone="reversed" size={28} />
        <p className="max-w-xs text-sm text-brand-bone/75">{t.footer.tagline}</p>
        <Suspense fallback={<span className="block h-9 w-32" />}>
          <LanguageSwitcher variant="outline" align="start" />
        </Suspense>
      </div>

      {FOOTER_GROUPS.map((group) => (
        <nav key={group.heading(t.footer)} aria-label={group.heading(t.footer)}>
          <h2 className="mb-3 font-sans text-sm font-semibold text-brand-bone">{group.heading(t.footer)}</h2>
          <ul className="flex flex-col gap-2">
            {group.links.map((link) => (
              <li key={link.path}>
                <Link
                  href={localizePath(locale, link.path)}
                  className="text-sm text-brand-bone/75 transition-colors hover:text-brand-bone"
                >
                  {link.label(t.nav)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </div>
    <div className="border-t border-white/10">
      <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-brand-bone/65 sm:px-6">
        <span className="tabular">© {year}</span> {t.footer.rights}
      </p>
    </div>
  </footer>
);
