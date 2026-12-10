import { XIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ShopCopy } from '@/i18n/dictionaries/storefront/en';
import type { ShopChip } from '../shop-chips';

type ShopChipsBarProps = {
  chips: readonly ShopChip[];
  /** The address with every filter cleared. */
  clearHref: string;
  copy: Pick<ShopCopy, 'removeFilter' | 'clearAll'>;
};

/** The chosen filters, each a link that removes it, then "Clear all". Scrolls sideways on phones. */
export const ShopChipsBar = ({ chips, clearHref, copy }: ShopChipsBarProps): ReactNode => {
  if (chips.length === 0) return null;
  return (
    <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
      <ul className="flex shrink-0 items-center gap-2 sm:shrink sm:flex-wrap">
        {chips.map((chip) => (
          <li key={chip.key} className="shrink-0">
            <Link
              href={chip.href}
              scroll={false}
              aria-label={`${copy.removeFilter}${chip.label}`}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-primary-soft ps-3.5 pe-2.5 text-sm font-medium whitespace-nowrap text-primary-ink transition-colors hover:bg-primary-soft/70"
            >
              {chip.label}
              <XIcon aria-hidden className="size-4" />
            </Link>
          </li>
        ))}
      </ul>
      <Link href={clearHref} scroll={false} className="flex min-h-11 shrink-0 items-center px-2 text-sm font-semibold whitespace-nowrap text-link underline-offset-4 hover:underline">
        {copy.clearAll}
      </Link>
    </div>
  );
};
