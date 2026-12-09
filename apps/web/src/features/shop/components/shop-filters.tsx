'use client';

import { PUBLIC_PRODUCT_SORTS } from '@nuvora/contracts';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { FilterSelect } from '@/features/products/components/filter-select';
import { useI18n } from '@/i18n/i18n-provider';
import { DEFAULT_SHOP_PARAMS, shopSearch, type ShopParams } from '../shop-params';

/** Best sellers first: it is the shop's default order. */
const SHOP_SORTS = [DEFAULT_SHOP_PARAMS.sort, ...PUBLIC_PRODUCT_SORTS.filter((sort) => sort !== DEFAULT_SHOP_PARAMS.sort)];

type ShopFiltersProps = { params: ShopParams };

/** Sends a change to the address bar, back on page 1: filtered pages can be shared and the server renders them. */
const useShopNavigation = (params: ShopParams): { go: (patch: Partial<ShopParams>) => void; pending: boolean } => {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const go = (patch: Partial<ShopParams>): void =>
    startTransition(() => router.push(`${pathname}${shopSearch({ ...params, page: 1, ...patch })}`, { scroll: false }));
  return { go, pending };
};

/** The shop's search box. Keyed by the query where it is used, so removing the search chip empties it. */
export const ShopSearch = ({ params }: ShopFiltersProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.shop;
  const { go, pending } = useShopNavigation(params);
  const [q, setQ] = useState(params.q);

  const apply = (event: FormEvent): void => {
    event.preventDefault();
    go({ q: q.trim() });
  };

  return (
    <form onSubmit={apply} role="search" className="flex gap-2" aria-busy={pending}>
      <Input type="search" value={q} onChange={(event) => setQ(event.target.value)} placeholder={copy.search} aria-label={copy.search} className="min-h-11" />
      <Button type="submit" variant="outline" className="min-h-11">
        {pending ? <Spinner /> : copy.searchAction}
      </Button>
    </form>
  );
};

/** The order of the results, applied at once. */
export const ShopSort = ({ params }: ShopFiltersProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.shop;
  const { go } = useShopNavigation(params);
  return (
    <FilterSelect
      id="shop-sort"
      label={copy.sort}
      value={params.sort}
      options={SHOP_SORTS.map((sort) => ({ value: sort, label: copy.sorts[sort] }))}
      onChange={(sort) => go({ sort: sort || DEFAULT_SHOP_PARAMS.sort })}
      triggerClassName="h-11 min-h-11"
    />
  );
};
