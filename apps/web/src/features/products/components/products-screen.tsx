'use client';

import { PRODUCT_SORTS, STOCK_FILTERS, type AdminProductListItem, type ProductStatus } from '@nuvora/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageIcon, PlusIcon } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { useCurrentUser } from '@/features/auth/use-session';
import { localizePath } from '@/i18n/config';
import { fill, formatDate, formatNumber, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { productActions } from '../access';
import { bulkDeleteProducts, bulkProductStatus, listProducts } from '../api';
import { DEFAULT_PRODUCT_FILTERS, toProductsQuery, type ProductFilters } from '../query';
import { FilterSelect } from './filter-select';

/** `?product=<id>` opens the editor, `?product=new` a new product: query parameters, not route segments. */
export const PRODUCT_PARAM = 'product';
export const NEW_PRODUCT = 'new';
export const PRODUCTS_QUERY_KEY = 'admin-products';
/** Cloudinary already serves sized, optimised files: Next does not re-process them. */
const THUMBNAIL_SIZE = 40;

type BulkAction = 'publish' | 'unpublish' | 'archive' | 'delete';

const STATUS_OF: Readonly<Record<Exclude<BulkAction, 'delete'>, ProductStatus>> = { publish: 'active', unpublish: 'draft', archive: 'archived' };

const STATUS_VARIANT: Readonly<Record<ProductStatus, 'secondary' | 'outline' | 'default'>> = { active: 'default', draft: 'secondary', archived: 'outline' };

export const productHref = (locale: Parameters<typeof localizePath>[0], id: string): string =>
  `${localizePath(locale, '/admin/products')}?${PRODUCT_PARAM}=${encodeURIComponent(id)}`;

export const ProductsScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.catalog.products;
  const actions = productActions(useCurrentUser());
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<ProductFilters>(DEFAULT_PRODUCT_FILTERS);
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<BulkAction | null>(null);

  const products = useQuery({
    queryKey: [PRODUCTS_QUERY_KEY, filters],
    queryFn: () => listProducts(toProductsQuery(filters)),
    placeholderData: keepPreviousData,
  });

  const update = (patch: Partial<ProductFilters>): void => {
    setSelected(new Set());
    setFilters((current) => ({ ...current, page: 1, ...patch }));
  };

  const bulk = useMutation({
    mutationFn: async (action: BulkAction) => {
      const ids = [...selected];
      if (action === 'delete') return { kind: 'deleted' as const, count: (await bulkDeleteProducts(ids)).deleted, refused: 0 };
      const result = await bulkProductStatus(ids, STATUS_OF[action]);
      return { kind: 'updated' as const, count: result.updated.length, refused: result.refused.length };
    },
    onSuccess: (result) => {
      toast.success(fill(result.kind === 'deleted' ? copy.bulk.deleted : copy.bulk.done, { count: formatNumber(locale, result.count) }));
      if (result.refused > 0) toast.warning(fill(copy.bulk.refused, { count: formatNumber(locale, result.refused) }));
      setSelected(new Set());
      setPending(null);
      void queryClient.invalidateQueries({ queryKey: [PRODUCTS_QUERY_KEY] });
    },
    onError: (error) => {
      toast.error(errorMessage(error, t.errors));
      setPending(null);
    },
  });

  const search = (event: FormEvent): void => {
    event.preventDefault();
    update({ q: draft });
  };

  const items = products.data?.items ?? [];
  const allSelected = items.length > 0 && items.every((item) => selected.has(item.id));
  const toggle = (id: string, on: boolean): void =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const lastPage = products.data ? Math.max(1, Math.ceil(products.data.total / products.data.pageSize)) : 1;
  const canBulk = actions.publish || actions.remove;
  const isFiltered = JSON.stringify({ ...filters, page: 1 }) !== JSON.stringify(DEFAULT_PRODUCT_FILTERS);

  const confirmText: Readonly<Record<BulkAction, string>> = {
    publish: copy.bulk.confirmPublish,
    unpublish: copy.bulk.confirmUnpublish,
    archive: copy.bulk.confirmArchive,
    delete: copy.bulk.confirmDelete,
  };

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={copy.title}
        lead={copy.lead}
        actions={
          actions.edit ? (
            <Button render={<Link href={productHref(locale, 'new')} />} nativeButton={false}>
              <PlusIcon data-icon="inline-start" />
              {copy.create}
            </Button>
          ) : null
        }
      />

      <div className="flex flex-col gap-3">
        <form onSubmit={search} role="search" className="flex max-w-xl gap-2">
          <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={copy.search} aria-label={copy.search} />
          <Button type="submit" variant="outline">{copy.searchAction}</Button>
        </form>
        <div className="flex flex-wrap items-end gap-3">
          <FilterSelect
            id="products-status"
            label={copy.filters.status}
            anyLabel={copy.filters.anyStatus}
            value={filters.status}
            options={(['draft', 'active', 'archived'] as const).map((status) => ({ value: status, label: copy.statuses[status] }))}
            onChange={(status) => update({ status })}
          />
          <FilterSelect
            id="products-stock"
            label={copy.filters.stock}
            anyLabel={copy.filters.anyStock}
            value={filters.stock}
            options={STOCK_FILTERS.map((stock) => ({ value: stock, label: copy.stockFilters[stock] }))}
            onChange={(stock) => update({ stock })}
          />
          <FilterSelect
            id="products-sort"
            label={copy.filters.sort}
            value={filters.sort}
            options={PRODUCT_SORTS.map((sort) => ({ value: sort, label: copy.sorts[sort] }))}
            onChange={(sort) => update({ sort: sort || 'updated' })}
          />
          <FilterSelect
            id="products-order"
            label={copy.order[filters.order]}
            value={filters.order}
            options={(['desc', 'asc'] as const).map((order) => ({ value: order, label: copy.order[order] }))}
            onChange={(order) => update({ order: order || 'desc' })}
          />
          <label className="flex w-28 flex-col gap-1 text-xs text-muted-foreground">
            {copy.filters.priceMin}
            <Input inputMode="decimal" dir="ltr" className="h-9" value={filters.priceMin} onChange={(event) => update({ priceMin: event.target.value })} />
          </label>
          <label className="flex w-28 flex-col gap-1 text-xs text-muted-foreground">
            {copy.filters.priceMax}
            <Input inputMode="decimal" dir="ltr" className="h-9" value={filters.priceMax} onChange={(event) => update({ priceMax: event.target.value })} />
          </label>
          {isFiltered ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft('');
                update(DEFAULT_PRODUCT_FILTERS);
              }}
            >
              {copy.filters.reset}
            </Button>
          ) : null}
        </div>
      </div>

      {canBulk && selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-2 text-sm">
          <span className="px-2 tabular-nums">{fill(copy.selected, { count: formatNumber(locale, selected.size) })}</span>
          {actions.publish ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setPending('publish')}>{copy.bulk.publish}</Button>
              <Button size="sm" variant="outline" onClick={() => setPending('unpublish')}>{copy.bulk.unpublish}</Button>
              <Button size="sm" variant="outline" onClick={() => setPending('archive')}>{copy.bulk.archive}</Button>
            </>
          ) : null}
          {actions.remove ? (
            <Button size="sm" variant="destructive" onClick={() => setPending('delete')}>{copy.bulk.delete}</Button>
          ) : null}
        </div>
      ) : null}

      {products.isPending ? <Skeleton className="h-96 w-full rounded-xl" /> : null}
      {products.error ? <QueryError error={products.error} onRetry={() => void products.refetch()} /> : null}
      {products.data && items.length === 0 ? <p className="text-sm text-muted-foreground">{isFiltered ? copy.empty : copy.emptyCatalogue}</p> : null}
      {items.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              {canBulk ? (
                <TableHead className="w-10">
                  <Checkbox
                    aria-label={copy.columns.select}
                    checked={allSelected}
                    onCheckedChange={(on) => setSelected(on ? new Set(items.map((item) => item.id)) : new Set())}
                  />
                </TableHead>
              ) : null}
              <TableHead>{copy.columns.product}</TableHead>
              <TableHead>{copy.columns.status}</TableHead>
              <TableHead className="text-end">{copy.columns.stock}</TableHead>
              <TableHead>{copy.columns.type}</TableHead>
              <TableHead className="text-end">{copy.columns.price}</TableHead>
              <TableHead className="text-end">{copy.columns.variants}</TableHead>
              <TableHead>{copy.columns.updated}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <ProductRow key={item.id} item={item} selectable={canBulk} selected={selected.has(item.id)} onSelect={(on) => toggle(item.id, on)} />
            ))}
          </TableBody>
        </Table>
      ) : null}

      {products.data ? (
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular-nums">{fill(copy.total, { count: formatNumber(locale, products.data.total) })}</span>
          {lastPage > 1 ? (
            <span className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>{copy.previous}</Button>
              <Button type="button" variant="outline" size="sm" disabled={filters.page >= lastPage} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>{copy.next}</Button>
            </span>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={copy.bulk.confirmTitle}
        description={pending ? fill(confirmText[pending], { count: formatNumber(locale, selected.size) }) : ''}
        confirmLabel={copy.bulk.confirm}
        destructive={pending === 'delete'}
        isPending={bulk.isPending}
        onConfirm={() => pending && bulk.mutate(pending)}
      />
    </div>
  );
};

type ProductRowProps = { item: AdminProductListItem; selectable: boolean; selected: boolean; onSelect: (on: boolean) => void };

const ProductRow = ({ item, selectable, selected, onSelect }: ProductRowProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.catalog.products;
  const price = (value: string): string => formatPrice(locale, Number(value));
  const priceLabel = (): string => {
    if (!item.priceMin || !item.priceMax) return '—';
    if (item.priceMin === item.priceMax) return price(item.priceMin);
    return fill(copy.priceRange, { min: price(item.priceMin), max: price(item.priceMax) });
  };
  return (
    <TableRow data-state={selected ? 'selected' : undefined}>
      {selectable ? (
        <TableCell>
          <Checkbox aria-label={`${copy.columns.select}: ${item.title}`} checked={selected} onCheckedChange={(on) => onSelect(on === true)} />
        </TableCell>
      ) : null}
      <TableCell>
        <Link href={productHref(locale, item.id)} className="flex items-center gap-3 font-medium underline-offset-4 hover:underline">
          {item.thumbnailUrl ? (
            <Image src={item.thumbnailUrl} alt="" width={THUMBNAIL_SIZE} height={THUMBNAIL_SIZE} unoptimized className="size-10 shrink-0 rounded-md object-cover outline outline-1 -outline-offset-1 outline-black/10" />
          ) : (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted" title={copy.noImage}>
              <ImageIcon aria-hidden className="size-4 text-muted-foreground" />
            </span>
          )}
          <span dir="auto">{item.title}</span>
        </Link>
      </TableCell>
      <TableCell>
        <Badge variant={STATUS_VARIANT[item.status]}>{copy.statuses[item.status]}</Badge>
      </TableCell>
      <TableCell className="text-end tabular-nums">{formatNumber(locale, item.available)}</TableCell>
      <TableCell>{item.typeName ?? '—'}</TableCell>
      <TableCell className="text-end tabular-nums">{priceLabel()}</TableCell>
      <TableCell className="text-end tabular-nums">{formatNumber(locale, item.variantCount)}</TableCell>
      <TableCell>{formatDate(locale, item.updatedAt)}</TableCell>
    </TableRow>
  );
};
