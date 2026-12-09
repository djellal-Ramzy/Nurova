import { localizePath, type Locale } from '@/i18n/config';
import { cn } from '@/lib/utils';

export const categoryPath = (locale: Locale, slug: string): string => localizePath(locale, `/shop/c/${encodeURIComponent(slug)}`);

/** A category row of the filter panel: 44 px high, the current one highlighted. */
export const categoryLinkClass = (active: boolean): string =>
  cn(
    'flex min-h-11 items-center rounded-lg px-3 text-sm transition-colors',
    active ? 'bg-primary-soft font-semibold text-primary-ink' : 'text-foreground hover:bg-muted',
  );
