import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { OVER_BAND } from '@/features/storefront/components/page-intro';
import { cn } from '@/lib/utils';

const SKELETON_CARDS = 8;

/** The shop's two cards (filter panel; result line with the sort, then the grid) while the catalogue loads, at their final size so nothing jumps. */
export const ShopSkeleton = (): ReactNode => (
  <div aria-hidden className={cn('relative mx-auto grid max-w-7xl items-start gap-6 px-4 sm:px-6 lg:grid-cols-[17rem_minmax(0,1fr)]', OVER_BAND)}>
    <Skeleton className="hidden h-96 rounded-xl bg-card shadow-sm lg:block" />
    <div className="flex flex-col gap-6 rounded-xl bg-card p-4 shadow-sm sm:p-6">
      <div className="flex items-end justify-between gap-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-14 w-40" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: SKELETON_CARDS }, (_, index) => (
          <Skeleton key={index} className="aspect-[3/4] rounded-xl" />
        ))}
      </div>
    </div>
  </div>
);
