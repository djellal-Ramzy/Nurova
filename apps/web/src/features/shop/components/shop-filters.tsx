'use client';

import { PUBLIC_PRODUCT_SORTS, type PublicFilter, type PublicProductSort } from '@nuvora/contracts';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { FilterSelect } from '@/features/products/components/filter-select';
import { useI18n } from '@/i18n/i18n-provider';
import { shopSearch, type ShopParams } from '../shop-params';

type ShopFiltersProps = { params: ShopParams; attributeFilters: readonly PublicFilter[] };

/** The sort menu: best selling is not offered in the shop yet. */
const SHOP_SORTS = PUBLIC_PRODUCT_SORTS.filter((sort): sort is Exclude<PublicProductSort, 'best_selling'> => sort !== 'best_selling');

const DEFAULTS: ShopParams = { q: '', sort: 'newest', priceMin: '', priceMax: '', inStock: false, onSale: false, page: 1, filters: [], options: [] };

/** Every change goes to the address bar: filtered pages can be shared and the server renders them. */
export const ShopFilters = ({ params, attributeFilters }: ShopFiltersProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.shop;
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.q);
  const [priceMin, setPriceMin] = useState(params.priceMin);
  const [priceMax, setPriceMax] = useState(params.priceMax);

  const go = (patch: Partial<ShopParams>): void =>
    startTransition(() => router.push(`${pathname}${shopSearch({ ...params, page: 1, ...patch })}`, { scroll: false }));

  const toggleFilter = (filter: string, on: boolean): void =>
    go({ filters: on ? [...params.filters, filter] : params.filters.filter((current) => current !== filter) });

  const apply = (event: FormEvent): void => {
    event.preventDefault();
    go({ q: q.trim(), priceMin: priceMin.trim(), priceMax: priceMax.trim() });
  };

  const isFiltered = shopSearch({ ...params, page: 1, sort: 'newest' }) !== '';

  return (
    <div className="flex flex-col gap-5" aria-busy={pending}>
      <form onSubmit={apply} className="flex flex-col gap-5">
        <div role="search" className="flex gap-2">
          <Input type="search" value={q} onChange={(event) => setQ(event.target.value)} placeholder={copy.search} aria-label={copy.search} />
          <Button type="submit" variant="outline">{pending ? <Spinner /> : copy.searchAction}</Button>
        </div>
        <FilterSelect id="shop-sort" label={copy.sort} value={params.sort} options={SHOP_SORTS.map((sort) => ({ value: sort, label: copy.sorts[sort] }))} onChange={(sort) => go({ sort: sort || 'newest' })} />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{copy.price}</legend>
          <div className="flex items-center gap-2">
            <Input inputMode="decimal" dir="ltr" aria-label={copy.priceMin} placeholder={copy.priceMin} value={priceMin} onChange={(event) => setPriceMin(event.target.value)} />
            <Input inputMode="decimal" dir="ltr" aria-label={copy.priceMax} placeholder={copy.priceMax} value={priceMax} onChange={(event) => setPriceMax(event.target.value)} />
          </div>
          <Button type="submit" size="sm" variant="secondary" className="self-start">{copy.apply}</Button>
        </fieldset>
      </form>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={params.inStock} onCheckedChange={(on) => go({ inStock: on === true })} />
        {copy.inStock}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={params.onSale} onCheckedChange={(on) => go({ onSale: on === true })} />
        {copy.onSale}
      </label>
      {attributeFilters.map((filter) => (
        <fieldset key={filter.code} className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{filter.label}</legend>
          {(filter.kind === 'boolean' ? [{ code: 'true', label: t.admin.catalog.editor.attributes.yes }] : filter.options).map((option) => {
            const value = `${filter.code}:${option.code}`;
            return (
              <label key={value} className="flex items-center gap-2 text-sm">
                <Checkbox checked={params.filters.includes(value)} onCheckedChange={(on) => toggleFilter(value, on === true)} />
                {option.label}
              </label>
            );
          })}
        </fieldset>
      ))}
      {isFiltered ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            setQ('');
            setPriceMin('');
            setPriceMax('');
            go(DEFAULTS);
          }}
        >
          {copy.clear}
        </Button>
      ) : null}
    </div>
  );
};
