'use client';

import type { ContentProductOption } from '@nuvora/contracts';
import { RAIL_PRODUCT_IDS } from '@nuvora/validation';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { usePickedProducts, useProductOptions } from '../../query';

const SEARCH_DEBOUNCE_MS = 300;
const FIRST = 0;
const STEP = 1;
/** A draft product can be picked ahead of its launch; it is marked, and the row skips it until published. */
const SALEABLE_STATUS = 'active';

type ProductPickerProps = {
  value: string[];
  onChange: (next: string[]) => void;
  error?: string;
  readOnly?: boolean;
};

const move = (ids: string[], index: number, by: number): string[] => {
  const next = [...ids];
  const [item] = next.splice(index, STEP);
  if (item !== undefined) next.splice(index + by, FIRST, item);
  return next;
};

const THUMB_SIZES = '44px';

const Thumb = ({ url }: { url: string | null }): ReactNode => (
  <span aria-hidden className="relative size-11 shrink-0 overflow-hidden rounded-md bg-muted">
    {url ? <CloudImage src={url} alt="" fill sizes={THUMB_SIZES} className="object-cover" /> : null}
  </span>
);

/**
 * Picks the products of a hand-picked row: a search over the catalogue adds
 * products, and the chosen ones form an ordered list (the order shown in the
 * row) with move up, move down and remove.
 */
export const ProductPicker = ({ value, onChange, error, readOnly = false }: ProductPickerProps): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const searchId = useId();
  const [search, setSearch] = useState('');
  // Titles of products seen in a search, so the chosen list can name them.
  const [added, setAdded] = useState<Record<string, ContentProductOption>>({});
  // The row's saved products, asked once when the form opens (what is added later is already known).
  const [saved] = useState(value);
  const { data: savedOptions = [] } = usePickedProducts(saved);
  const known: Record<string, ContentProductOption> = { ...Object.fromEntries(savedOptions.map((option) => [option.id, option])), ...added };
  const query = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS);
  const { data: results = [], isFetching } = useProductOptions(query);
  const full = value.length >= RAIL_PRODUCT_IDS.max;

  const add = (option: ContentProductOption): void => {
    setAdded((current) => ({ ...current, [option.id]: option }));
    onChange([...value, option.id]);
  };


  return (
    <div className="flex flex-col gap-4">
      <Field className="gap-1">
        <FieldLabel htmlFor={searchId}>{copy.pickerSearch}</FieldLabel>
        <Input id={searchId} type="search" value={search} placeholder={copy.pickerPlaceholder} readOnly={readOnly} onChange={(event) => setSearch(event.target.value)} />
      </Field>
      {readOnly ? null : (
        <ul aria-busy={isFetching} className="flex flex-col divide-y rounded-lg border">
          {results.length === 0 && !isFetching ? <li className="p-3 text-sm text-muted-foreground">{copy.pickerEmpty}</li> : null}
          {results.map((option) => {
            const added = value.includes(option.id);
            const unavailable = option.status !== SALEABLE_STATUS;
            return (
              <li key={option.id} className="flex items-center gap-3 p-2">
                <Thumb url={option.imageUrl} />
                <span className="min-w-0 flex-1 truncate text-sm">{option.title}</span>
                {unavailable ? <span className="text-xs text-muted-foreground">{copy.pickerOffline}</span> : null}
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 min-w-11"
                  disabled={added || full}
                  aria-label={fill(copy.pickerAdd, { title: option.title })}
                  onClick={() => add(option)}
                >
                  {added ? copy.pickerAdded : <PlusIcon aria-hidden />}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Field data-invalid={error ? true : undefined} className="gap-2">
        <p className="text-sm font-medium">{fill(copy.pickerSelected, { n: value.length, max: RAIL_PRODUCT_IDS.max })}</p>
        {value.length === 0 ? <p className="text-sm text-muted-foreground">{copy.pickerNone}</p> : null}
        <ol className="flex flex-col gap-2">
          {value.map((id, index) => {
            const option = known[id];
            const title = option?.title ?? fill(copy.pickerUnknown, { n: index + STEP });
            return (
              <li key={id} className="flex items-center gap-2 rounded-lg border bg-card p-2">
                <Thumb url={option?.imageUrl ?? null} />
                <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
                {readOnly ? null : (
                  <span className="flex shrink-0">
                    <Button type="button" variant="ghost" className="min-h-11 min-w-11" disabled={index === FIRST} aria-label={fill(copy.pickerUp, { title })} onClick={() => onChange(move(value, index, -STEP))}>
                      <ArrowUpIcon aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-h-11 min-w-11"
                      disabled={index === value.length - STEP}
                      aria-label={fill(copy.pickerDown, { title })}
                      onClick={() => onChange(move(value, index, STEP))}
                    >
                      <ArrowDownIcon aria-hidden />
                    </Button>
                    <Button type="button" variant="ghost" className="min-h-11 min-w-11" aria-label={fill(copy.pickerRemove, { title })} onClick={() => onChange(value.filter((other) => other !== id))}>
                      <XIcon aria-hidden />
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </div>
  );
};
