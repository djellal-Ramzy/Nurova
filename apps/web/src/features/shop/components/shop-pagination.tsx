import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Locale } from '@/i18n/config';
import type { ShopCopy } from '@/i18n/dictionaries/storefront/en';
import { fill, formatNumber } from '@/i18n/format';
import { cn } from '@/lib/utils';
import { pageWindow, previousPage } from '../page-window';

const FIRST_PAGE = 1;

type ShopPaginationProps = {
  page: number;
  pages: number;
  pageHref: (page: number) => string;
  locale: Locale;
  copy: Pick<ShopCopy, 'page' | 'firstPage' | 'previousPage' | 'nextPage' | 'lastPage'>;
};

const CELL = 'flex size-11 items-center justify-center rounded-full text-sm tabular-nums';
const LINK = cn(CELL, 'text-foreground transition-colors hover:bg-muted');

type StepProps = { target: number; enabled: boolean; label: string; icon: LucideIcon; rel?: 'prev' | 'next'; pageHref: (page: number) => string };

/** First, previous, next or last: an arrow link, or a greyed arrow when there is nowhere to go. Arrows point the reading way. */
const Step = ({ target, enabled, label, icon: Icon, rel, pageHref }: StepProps): ReactNode =>
  enabled ? (
    <Link href={pageHref(target)} rel={rel} aria-label={label} title={label} className={LINK}>
      <Icon aria-hidden className="size-4 rtl:rotate-180" />
    </Link>
  ) : (
    <span aria-hidden className={cn(CELL, 'text-muted-foreground/50')}>
      <Icon className="size-4 rtl:rotate-180" />
    </span>
  );

/** Numbered pages: first, previous, a window of pages, next, last. Nothing with a single page. */
export const ShopPagination = ({ page, pages, pageHref, locale, copy }: ShopPaginationProps): ReactNode => {
  if (pages <= FIRST_PAGE) return null;
  const hasPrevious = page > FIRST_PAGE;
  const hasNext = page < pages;
  return (
    <nav className="flex justify-center border-t pt-5" aria-label={fill(copy.page, { page: formatNumber(locale, page), pages: formatNumber(locale, pages) })}>
      <ul className="flex flex-wrap items-center justify-center gap-1">
        <li>
          <Step target={FIRST_PAGE} enabled={hasPrevious} label={copy.firstPage} icon={ChevronsLeftIcon} pageHref={pageHref} />
        </li>
        <li>
          <Step target={previousPage(page, pages)} enabled={hasPrevious} label={copy.previousPage} icon={ChevronLeftIcon} rel="prev" pageHref={pageHref} />
        </li>
        {pageWindow(page, pages).map((number) => (
          <li key={number}>
            {number === page ? (
              <span aria-current="page" className={cn(CELL, 'bg-primary font-semibold text-primary-foreground')}>
                {formatNumber(locale, number)}
              </span>
            ) : (
              <Link href={pageHref(number)} className={LINK}>
                {formatNumber(locale, number)}
              </Link>
            )}
          </li>
        ))}
        <li>
          <Step target={page + 1} enabled={hasNext} label={copy.nextPage} icon={ChevronRightIcon} rel="next" pageHref={pageHref} />
        </li>
        <li>
          <Step target={pages} enabled={hasNext} label={copy.lastPage} icon={ChevronsRightIcon} pageHref={pageHref} />
        </li>
      </ul>
    </nav>
  );
};
