'use client';

import type { AdminMedia, InventoryLevel } from '@nuvora/contracts';
import { PlusIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { StockDialog } from './stock-dialog';
import { syncMatrix, type EditorOption, type EditorValue, type MatrixRow } from '../../editor/matrix';

const MAX_OPTIONS = 3;
const NO_IMAGE = '__none__';

// Whitespace runs, removed from generated SKUs. In "TS M Rouge" it finds the two spaces; "TS-M" has none.
// https://regex101.com/?flavor=javascript&regex=%5Cs%2B&flags=g&testString=TS%20M%20Rouge%0ATS-M
const WHITESPACE = /\s+/g;

// Anything but a digit, removed from stock counts. In "1a2" it finds "a"; "12" has none.
// https://regex101.com/?flavor=javascript&regex=%5CD&flags=g&testString=1a2%0A12
const NON_DIGITS = /\D/g;

type VariantsCardProps = {
  options: EditorOption[];
  rows: MatrixRow[];
  media: readonly AdminMedia[];
  /** Stock of saved variants, by id. */
  levels: ReadonlyMap<string, InventoryLevel>;
  /** Called after a stock change made from the stock dialog. */
  onStockChanged: () => void;
  stock: 'edit' | 'read' | 'none';
  skuPrefix: string;
  onChange: (options: EditorOption[], rows: MatrixRow[]) => void;
};

const newKey = (): string => crypto.randomUUID();

const newValue = (): EditorValue => ({ key: newKey(), value: '', valueAr: '', valueFr: '', valueEn: '', swatchHex: '' });

/** Options (with their values) and the matrix of combinations: one row per variant to sell. */
export const VariantsCard = ({ options, rows, media, levels, stock, skuPrefix, onChange, onStockChanged }: VariantsCardProps): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.admin.catalog.editor.variants;
  const stockCopy = t.admin.catalog.stock;
  const [stockOf, setStockOf] = useState<MatrixRow | null>(null);
  const onHand = (id: string): number => levels.get(id)?.onHand ?? 0;
  const defaults = { price: rows[0]?.price ?? '', skuPrefix };

  const setOptions = (next: EditorOption[]): void => onChange(next, syncMatrix(next, rows, defaults));
  const setOption = (key: string, patch: Partial<EditorOption>): void => setOptions(options.map((option) => (option.key === key ? { ...option, ...patch } : option)));
  const setValue = (option: EditorOption, valueKey: string, patch: Partial<EditorValue>): void =>
    setOption(option.key, { values: option.values.map((value) => (value.key === valueKey ? { ...value, ...patch } : value)) });
  const setRow = (key: string, patch: Partial<MatrixRow>): void => onChange(options, rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const labelOf = (valueKey: string): string => {
    const value = options.flatMap((option) => option.values).find((candidate) => candidate.key === valueKey);
    return value ? value.valueAr || value.value : '';
  };

  const fillSkus = (): void =>
    onChange(
      options,
      rows.map((row, index) => (row.sku.trim() ? row : { ...row, sku: [skuPrefix, ...row.combination.map(labelOf), String(index + 1)].filter(Boolean).join('-').toUpperCase().replace(WHITESPACE, '') })),
    );

  const applyPrice = (price: string): void => onChange(options, rows.map((row) => ({ ...row, price })));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.lead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {options.map((option) => (
          <fieldset key={option.key} className="flex flex-col gap-3 rounded-lg border p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Input aria-label={copy.optionName} placeholder={copy.optionName} dir="ltr" value={option.name} onChange={(event) => setOption(option.key, { name: event.target.value })} />
              <Input aria-label={copy.optionNameAr} placeholder={copy.optionNameAr} dir="rtl" value={option.nameAr} onChange={(event) => setOption(option.key, { nameAr: event.target.value })} />
              <Input aria-label={copy.optionNameFr} placeholder={copy.optionNameFr} dir="ltr" value={option.nameFr} onChange={(event) => setOption(option.key, { nameFr: event.target.value })} />
              <Input aria-label={copy.optionNameEn} placeholder={copy.optionNameEn} dir="ltr" value={option.nameEn} onChange={(event) => setOption(option.key, { nameEn: event.target.value })} />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">{copy.values}</span>
              {option.values.map((value) => (
                <div key={value.key} className="flex flex-wrap items-center gap-2">
                  <Input aria-label={copy.value} placeholder={copy.value} dir="ltr" className="w-36" value={value.value} onChange={(event) => setValue(option, value.key, { value: event.target.value })} />
                  <Input aria-label={copy.valueAr} placeholder={copy.valueAr} dir="rtl" className="w-36" value={value.valueAr} onChange={(event) => setValue(option, value.key, { valueAr: event.target.value })} />
                  <input
                    type="color"
                    aria-label={copy.swatch}
                    title={copy.swatch}
                    className="size-8 cursor-pointer rounded border"
                    value={value.swatchHex || '#000000'}
                    onChange={(event) => setValue(option, value.key, { swatchHex: event.target.value.toUpperCase() })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={copy.removeValue}
                    disabled={option.values.length === 1}
                    onClick={() => setOption(option.key, { values: option.values.filter((candidate) => candidate.key !== value.key) })}
                  >
                    <XIcon />
                  </Button>
                </div>
              ))}
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setOption(option.key, { values: [...option.values, newValue()] })}>
                  <PlusIcon data-icon="inline-start" />
                  {copy.addValue}
                </Button>
                <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setOptions(options.filter((candidate) => candidate.key !== option.key))}>
                  <Trash2Icon data-icon="inline-start" />
                  {copy.removeOption}
                </Button>
              </div>
            </div>
          </fieldset>
        ))}
        {options.length < MAX_OPTIONS ? (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => setOptions([...options, { key: newKey(), name: '', nameAr: '', nameFr: '', nameEn: '', values: [newValue()] }])}
          >
            <PlusIcon data-icon="inline-start" />
            {copy.addOption}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{copy.maxOptions}</p>
        )}

        {options.length === 0 ? <p className="text-sm text-muted-foreground">{copy.single}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={fillSkus}>{copy.generateSkus}</Button>
          {rows.length > 1 ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => applyPrice(rows[0]?.price ?? '')}>{copy.applyPrice}</Button>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {options.length > 0 ? <TableHead className="w-12">{copy.columns.sell}</TableHead> : null}
                {options.length > 0 ? <TableHead>{copy.columns.variant}</TableHead> : null}
                <TableHead>{copy.columns.sku}</TableHead>
                <TableHead>{copy.columns.price}</TableHead>
                <TableHead>{copy.columns.compareAt}</TableHead>
                <TableHead>{copy.columns.cost}</TableHead>
                {stock === 'none' ? null : <TableHead>{copy.columns.stock}</TableHead>}
                <TableHead>{copy.columns.barcode}</TableHead>
                <TableHead>{copy.columns.image}</TableHead>
                <TableHead className="w-12">{copy.columns.active}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.key} className={row.enabled ? undefined : 'opacity-50'}>
                  {options.length > 0 ? (
                    <TableCell>
                      <Checkbox aria-label={copy.columns.sell} checked={row.enabled} onCheckedChange={(on) => setRow(row.key, { enabled: on === true })} />
                    </TableCell>
                  ) : null}
                  {options.length > 0 ? <TableCell className="whitespace-nowrap font-medium">{row.combination.map(labelOf).join(' / ')}</TableCell> : null}
                  <TableCell>
                    <Input aria-label={copy.columns.sku} dir="ltr" className="h-8 w-32 font-mono" value={row.sku} disabled={!row.enabled} onChange={(event) => setRow(row.key, { sku: event.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Input aria-label={copy.columns.price} dir="ltr" inputMode="decimal" className="h-8 w-28" value={row.price} disabled={!row.enabled} onChange={(event) => setRow(row.key, { price: event.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Input aria-label={copy.columns.compareAt} dir="ltr" inputMode="decimal" className="h-8 w-28" value={row.compareAtPrice} disabled={!row.enabled} onChange={(event) => setRow(row.key, { compareAtPrice: event.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Input aria-label={copy.columns.cost} dir="ltr" inputMode="decimal" className="h-8 w-28" value={row.costPrice} disabled={!row.enabled} onChange={(event) => setRow(row.key, { costPrice: event.target.value })} />
                  </TableCell>
                  {stock === 'none' ? null : (
                    <TableCell>
                      {stock === 'edit' ? (
                        <Input
                          aria-label={copy.columns.stock}
                          dir="ltr"
                          inputMode="numeric"
                          className="h-8 w-20"
                          placeholder={row.id ? formatNumber(locale, onHand(row.id)) : '0'}
                          value={row.stock}
                          disabled={!row.enabled}
                          onChange={(event) => setRow(row.key, { stock: event.target.value.replace(NON_DIGITS, '') })}
                        />
                      ) : (
                        <span className="tabular-nums">{row.id ? formatNumber(locale, onHand(row.id)) : '—'}</span>
                      )}
                      {row.id ? (
                        <Button type="button" size="xs" variant="link" onClick={() => setStockOf(row)}>
                          {stockCopy.open}
                        </Button>
                      ) : null}
                    </TableCell>
                  )}
                  <TableCell>
                    <Input aria-label={copy.columns.barcode} dir="ltr" className="h-8 w-32" value={row.barcode} disabled={!row.enabled} onChange={(event) => setRow(row.key, { barcode: event.target.value })} />
                  </TableCell>
                  <TableCell>
                    <ImagePicker media={media} value={row.imageId} disabled={!row.enabled} onChange={(imageId) => setRow(row.key, { imageId })} />
                  </TableCell>
                  <TableCell>
                    <Checkbox aria-label={copy.columns.active} checked={row.isActive} disabled={!row.enabled} onCheckedChange={(on) => setRow(row.key, { isActive: on === true })} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {stock === 'edit' ? <p className="text-xs text-muted-foreground">{copy.stockHint}</p> : null}
        {stock === 'read' ? <p className="text-xs text-muted-foreground">{copy.stockReadOnly}</p> : null}
        {stockOf?.id && levels.get(stockOf.id) ? (
          <StockDialog
            variantId={stockOf.id}
            variantTitle={stockOf.combination.map(labelOf).join(' / ') || stockOf.sku}
            level={levels.get(stockOf.id) ?? { variantId: stockOf.id, onHand: 0, reserved: 0, available: 0, lowStockThreshold: null }}
            canAdjust={stock === 'edit'}
            onClose={() => setStockOf(null)}
            onChanged={onStockChanged}
          />
        ) : null}
      </CardContent>
    </Card>
  );
};

type ImagePickerProps = { media: readonly AdminMedia[]; value: string | null; disabled: boolean; onChange: (imageId: string | null) => void };

const ImagePicker = ({ media, value, disabled, onChange }: ImagePickerProps): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.admin.catalog.editor.variants;
  const images = media.filter((item) => item.kind === 'image');
  const items = [{ value: NO_IMAGE, label: copy.noImage }, ...images.map((item, index) => ({ value: item.id, label: `#${formatNumber(locale, index + 1)}` }))];
  return (
    <Select items={items} value={value ?? NO_IMAGE} disabled={disabled || images.length === 0} onValueChange={(next) => onChange(next && next !== NO_IMAGE ? String(next) : null)}>
      <SelectTrigger aria-label={copy.columns.image} className="h-8 w-24">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
};
