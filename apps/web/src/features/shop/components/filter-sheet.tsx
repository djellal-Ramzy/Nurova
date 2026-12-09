'use client';

import type { PublicFacets } from '@nuvora/contracts';
import { SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { DEFAULT_SHOP_PARAMS, shopSearch, type ShopParams } from '../shop-params';
import { STAGED_COUNT_DELAY_MS, chosenCount, toggleStaged } from '../staged';
import { stagedFacetsAction } from '../staged-facets-action';
import { FacetPanel, type CategoryLevel } from './facet-panel';

type FilterSheetProps = {
  params: ShopParams;
  /** The current page's counts: the sheet starts from them, then shows the staged choice's own. */
  facets: PublicFacets;
  basePath: string;
  showCategories: boolean;
  categoryLevel?: CategoryLevel;
  /** The page's scope, so the staged total is counted where the page counts. */
  category?: string;
  campaign?: string;
};

type BodyProps = FilterSheetProps & { onClose: () => void };

/** The counts fetched for one staged address. */
type StagedFacets = { search: string; facets: PublicFacets };

/**
 * The phone's filters: a button showing how many choices are active, opening
 * a bottom sheet with the same panel. Choices there are staged and only sent
 * with "Show N products"; closing the sheet any other way drops them.
 */
export const FilterSheet = (props: FilterSheetProps): ReactNode => {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
        <SlidersHorizontalIcon aria-hidden />
        {fill(t.shop.filtersCount, { count: formatNumber(locale, chosenCount(props.params)) })}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" showCloseButton={false} className="max-h-[85dvh] gap-0 rounded-t-xl p-0">
          {/* Mounted only while open: every opening starts from the page's own filters. */}
          {open ? <FilterSheetBody {...props} onClose={() => setOpen(false)} /> : null}
        </SheetContent>
      </Sheet>
    </>
  );
};

/** The staged choice's counts, asked for once the choices settle; the last known counts stay shown meanwhile. */
const useStagedFacets = ({ staged, params, facets, category, campaign }: { staged: ShopParams; params: ShopParams; facets: PublicFacets; category?: string; campaign?: string }): { facets: PublicFacets; pending: boolean } => {
  const { locale } = useI18n();
  const [fetched, setFetched] = useState<StagedFacets | null>(null);
  const search = shopSearch(staged);
  const isCurrent = search === shopSearch(params);

  useEffect(() => {
    if (isCurrent) return undefined;
    let cancelled = false;
    const ask = async (): Promise<void> => {
      try {
        const counts = await stagedFacetsAction({ locale, params: staged, category, campaign });
        if (!cancelled) setFetched({ search, facets: counts });
      } catch {
        // An unreachable catalogue keeps the last counts; the page itself will tell the truth.
        if (!cancelled) setFetched((last) => ({ search, facets: last?.facets ?? facets }));
      }
    };
    const timer = setTimeout(() => void ask(), STAGED_COUNT_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, isCurrent, staged, locale, category, campaign, facets]);

  if (isCurrent) return { facets, pending: false };
  if (fetched?.search === search) return { facets: fetched.facets, pending: false };
  return { facets: fetched?.facets ?? facets, pending: true };
};

const FilterSheetBody = ({ params, facets, basePath, showCategories, categoryLevel, category, campaign, onClose }: BodyProps): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.shop;
  const router = useRouter();
  const [staged, setStaged] = useState<ShopParams>(params);
  /** Bumped by Clear: the panel's price fields start over, half-typed text included. */
  const [clears, setClears] = useState(0);
  const { facets: stagedFacets, pending } = useStagedFacets({ staged, params, facets, category, campaign });

  const clear = (): void => {
    setStaged(toggleStaged(staged, { ...DEFAULT_SHOP_PARAMS, sort: staged.sort }));
    setClears((count) => count + 1);
  };

  const show = (): void => {
    router.push(`${basePath}${shopSearch(staged)}`, { scroll: false });
    onClose();
  };

  // Category links still navigate; the sheet closes behind them.
  const closeOnLink = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target instanceof Element && event.target.closest('a')) onClose();
  };

  return (
    <>
      <SheetHeader className="flex-row items-center justify-between gap-2 border-b py-2 pe-2">
        <SheetTitle>{copy.filters}</SheetTitle>
        {/* The kit's own close button is 32 px and labelled in English only. */}
        <SheetClose render={<Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label={copy.closeFilters} />}>
          <XIcon aria-hidden />
        </SheetClose>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4" onClickCapture={closeOnLink}>
        <FacetPanel params={staged} facets={stagedFacets} basePath={basePath} showCategories={showCategories} categoryLevel={categoryLevel} onChange={setStaged} resetKey={clears} />
      </div>
      <SheetFooter className="flex-row gap-3 border-t">
        <Button type="button" variant="outline" className="min-h-11" onClick={clear}>
          {copy.clearStaged}
        </Button>
        <Button type="button" className="min-h-11 flex-1" onClick={show} aria-busy={pending}>
          {pending ? <Spinner /> : null}
          <span className="tabular-nums">{fill(copy.showProducts, { count: formatNumber(locale, stagedFacets.total) })}</span>
        </Button>
      </SheetFooter>
    </>
  );
};
