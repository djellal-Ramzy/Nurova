'use client';

import { STAFF_STOCK_REASONS, type InventoryLevel, type StaffStockReason } from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { adjustStock, setLowStockThreshold, stockMovements } from '@/features/catalog-structure/api';
import { fill, formatDateTime, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { FilterSelect } from '../filter-select';

type StockDialogProps = {
  variantId: string;
  variantTitle: string;
  level: InventoryLevel;
  /** inventory.adjust: change stock and the alert; otherwise history only. */
  canAdjust: boolean;
  onClose: () => void;
  onChanged: () => void;
};

type Mode = 'delta' | 'setTo';

// An optional minus sign then digits. Matches "-2", "15"; rejects "2.5", "abc", "".
// https://regex101.com/?flavor=javascript&regex=%5E-%3F%5Cd%2B%24&flags=gm&testString=-2%0A15%0A2.5%0Aabc
const WHOLE_NUMBER = /^-?\d+$/;

/** One variant's stock: counts, an adjustment (always recorded as a movement), the low-stock alert, the history. */
export const StockDialog = ({ variantId, variantTitle, level, canAdjust, onClose, onChanged }: StockDialogProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.catalog.stock;
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>('delta');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState<StaffStockReason>('received');
  const [note, setNote] = useState('');
  const [threshold, setThreshold] = useState(level.lowStockThreshold === null ? '' : String(level.lowStockThreshold));
  const movements = useQuery({ queryKey: ['stock-movements', variantId], queryFn: () => stockMovements(variantId, 1) });

  const after = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['stock-movements', variantId] });
    onChanged();
  };

  const adjust = useMutation({
    mutationFn: () => {
      const amount = Number(quantity);
      const base = { variantId, reason, ...(note.trim() ? { note: note.trim() } : {}) };
      return adjustStock(mode === 'delta' ? { ...base, delta: amount } : { ...base, setTo: amount });
    },
    onSuccess: () => {
      toast.success(copy.applied);
      setQuantity('');
      setNote('');
      after();
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const saveThreshold = useMutation({
    mutationFn: () => setLowStockThreshold(variantId, threshold.trim() ? Number(threshold) : null),
    onSuccess: () => {
      toast.success(t.admin.catalog.categories.saved);
      after();
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const validQuantity = WHOLE_NUMBER.test(quantity.trim()) && (mode === 'setTo' ? Number(quantity) >= 0 : Number(quantity) !== 0);
  const reasonLabel = (value: string): string => {
    if (value === 'sale') return copy.sale;
    const known = STAFF_STOCK_REASONS.find((candidate) => candidate === value);
    return known ? copy.reasons[known] : value;
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{fill(copy.title, { variant: variantTitle })}</DialogTitle>
        </DialogHeader>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {([['onHand', level.onHand], ['reserved', level.reserved], ['available', level.available]] as const).map(([key, value]) => (
            <div key={key} className="rounded-lg border p-2">
              <dt className="text-xs text-muted-foreground">{copy[key]}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatNumber(locale, value)}</dd>
            </div>
          ))}
        </dl>

        {canAdjust ? (
          <form
            className="flex flex-col gap-3 rounded-lg border p-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (validQuantity) adjust.mutate();
            }}
          >
            <div className="flex flex-wrap items-end gap-3">
              <FilterSelect id="stock-mode" label={copy.mode} value={mode} options={(['delta', 'setTo'] as const).map((value) => ({ value, label: copy.modes[value] }))} onChange={(value) => setMode(value || 'delta')} />
              <label className="flex w-28 flex-col gap-1 text-xs text-muted-foreground">
                {copy.quantity}
                <Input dir="ltr" inputMode="numeric" className="h-9" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
              </label>
              <FilterSelect id="stock-reason" label={copy.reason} value={reason} options={STAFF_STOCK_REASONS.map((value) => ({ value, label: copy.reasons[value] }))} onChange={(value) => setReason(value || 'received')} />
            </div>
            {mode === 'delta' ? <p className="text-xs text-muted-foreground">{copy.deltaHint}</p> : null}
            <Field>
              <FieldLabel htmlFor="stock-note">{copy.note}</FieldLabel>
              <Input id="stock-note" value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            <Button type="submit" className="self-start" disabled={!validQuantity || adjust.isPending}>{copy.apply}</Button>
          </form>
        ) : null}

        {canAdjust ? (
          <div className="flex flex-wrap items-end gap-3">
            <Field className="w-48">
              <FieldLabel htmlFor="stock-threshold">{copy.threshold}</FieldLabel>
              <Input id="stock-threshold" dir="ltr" inputMode="numeric" value={threshold} onChange={(event) => setThreshold(event.target.value.trim())} />
              <FieldDescription>{copy.thresholdHint}</FieldDescription>
            </Field>
            <Button variant="outline" disabled={saveThreshold.isPending || (threshold !== '' && !WHOLE_NUMBER.test(threshold))} onClick={() => saveThreshold.mutate()}>
              {copy.saveThreshold}
            </Button>
          </div>
        ) : null}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{copy.history}</h3>
          {movements.data && movements.data.items.length === 0 ? <p className="text-sm text-muted-foreground">{copy.noHistory}</p> : null}
          {movements.data && movements.data.items.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{copy.columns.date}</TableHead>
                  <TableHead className="text-end">{copy.columns.change}</TableHead>
                  <TableHead>{copy.columns.reason}</TableHead>
                  <TableHead>{copy.columns.by}</TableHead>
                  <TableHead>{copy.columns.note}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.data.items.map((movement) => (
                  <TableRow key={movement.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(locale, movement.createdAt)}</TableCell>
                    <TableCell className="text-end tabular-nums" dir="ltr">{movement.delta > 0 ? `+${movement.delta}` : movement.delta}</TableCell>
                    <TableCell>{reasonLabel(movement.reason)}</TableCell>
                    <TableCell>{movement.actor?.fullName ?? copy.system}</TableCell>
                    <TableCell dir="auto">{movement.note ?? ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </section>
      </DialogContent>
    </Dialog>
  );
};
