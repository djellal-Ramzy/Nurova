import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, IBM_Plex_Sans_Arabic, Instrument_Sans, JetBrains_Mono } from 'next/font/google';
import type { ReactNode } from 'react';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { DirectionProvider } from '@/components/ui/direction';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { siteConfig } from '@/config/site';
import { LOCALE_DEFINITIONS, LOCALES, directionOf, localizePath } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';
import { I18nProvider } from '@/i18n/i18n-provider';
import { resolveLocale, type LocaleParams } from '@/i18n/server';
import { cn } from '@/lib/utils';
import '../globals.css';

/** Design system faces: Bricolage Grotesque (display), Instrument Sans (text), JetBrains Mono (code). */
const display = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], variable: '--font-display', display: 'swap' });
const text = Instrument_Sans({ subsets: ['latin', 'latin-ext'], variable: '--font-text', display: 'swap' });
const code = JetBrains_Mono({ subsets: ['latin'], variable: '--font-code', display: 'swap' });

/**
 * The design system's faces carry no Arabic glyphs. IBM Plex Sans Arabic sits
 * next in every font stack, so Arabic text renders in it while Latin words and
 * digits inside Arabic sentences keep the brand faces.
 */
const arabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-arabic',
  display: 'swap',
});

export const generateStaticParams = (): Array<{ lang: string }> => LOCALES.map((lang) => ({ lang }));

export const viewport: Viewport = {
  // surface in each theme (design system tokens).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f1e9' },
    { media: '(prefers-color-scheme: dark)', color: '#0c1615' },
  ],
};

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const locale = await resolveLocale(props);
  const t = getDictionary(locale);
  return {
    metadataBase: new URL(siteConfig.url),
    title: { default: t.meta.title, template: `%s · ${siteConfig.name}` },
    description: t.meta.description,
    applicationName: siteConfig.name,
    alternates: {
      canonical: localizePath(locale, '/'),
      languages: Object.fromEntries(LOCALES.map((code) => [LOCALE_DEFINITIONS[code].intl, localizePath(code, '/')])),
    },
    openGraph: {
      siteName: siteConfig.name,
      locale: LOCALE_DEFINITIONS[locale].intl.replace('-', '_'),
      type: 'website',
    },
  };
};

type LocaleLayoutProps = LocaleParams & { children: ReactNode };

export default async function LocaleLayout(props: LocaleLayoutProps): Promise<ReactNode> {
  const locale = await resolveLocale(props);
  const direction = directionOf(locale);
  const t = getDictionary(locale);

  return (
    <html
      lang={LOCALE_DEFINITIONS[locale].intl}
      dir={direction}
      className={cn(display.variable, text.variable, code.variable, arabic.variable)}
      // next-themes sets the theme class on <html> before React hydrates.
      suppressHydrationWarning
    >
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:inset-s-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          {t.common.skipToContent}
        </a>
        <ThemeProvider>
          <I18nProvider locale={locale} dictionary={t}>
            <DirectionProvider direction={direction}>
              <TooltipProvider>
                {props.children}
                <Toaster position="top-center" dir={direction} richColors closeButton />
              </TooltipProvider>
            </DirectionProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
