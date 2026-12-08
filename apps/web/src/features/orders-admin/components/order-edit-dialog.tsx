'use client';

import type { AdminOrderDetail } from '@nuvora/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MinusIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { fill, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { ordersApi, ordersKeys } from '../api';
import { discountRemovalOf, editDraftOf, editRequestOf, isStaleOrder, type EditDraft } from '../model';
import { orderErrorMessage } from './order-detail-screen';

const MAX_QUANTITY = 20;

type OrderEditDialogProps = { order: AdminOrderDetail; onClose: () => void; onStale: () => void };

/** Contact, address and quantities in one save, sent with the version read (a stale order asks to reload). */
export const OrderEditDialog = ({ order, onClose, onStale }: OrderEditDialogProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.orders;
  const client = useQueryClient();
  const [draft, setDraft] = useState<EditDraft>(() => editDraftOf(order));
  /** Set when the API answered that this edit drops the discount; any further change asks again. */
  const [removal, setRemoval] = useState<{ total: string } | null>(null);
  const set = <K extends keyof EditDraft>(key: K, value: EditDraft[K]): void => {
    setRemoval(null);
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const setQuantity = (variantId: string, quantity: number): void => set('quantities', { ...draft.quantities, [variantId]: Math.max(0, Math.min(MAX_QUANTITY, quantity)) });
  const request = editRequestOf(order, draft);
  const changed = Object.keys(request).length > 1;
  const kept = Object.values(draft.quantities).some((quantity) => quantity > 0);

  const save = useMutation({
    mutationFn: (confirmDiscountRemoval: boolean) => ordersApi.edit(order.id, confirmDiscountRemoval ? { ...request, confirmDiscountRemoval } : request),
    onSuccess: (updated) => {
      client.setQueryData(ordersKeys.detail(order.id), updated);
      void client.invalidateQueries({ queryKey: ordersKeys.all });
      toast.success(copy.edit.saved);
      onClose();
    },
    onError: (error) => {
      const removed = discountRemovalOf(error);
      if (removed) {
        setRemoval(removed);
        return;
      }
      if (isStaleOrder(error)) {
        onClose();
        onStale();
        return;
      }
      toast.error(orderErrorMessage(error, t));
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{fill(copy.edit.title, { order: order.orderNumber })}</DialogTitle>
          <DialogDescription>{copy.edit.lead}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="edit-name">{copy.edit.fullName}</FieldLabel>
            <Input id="edit-name" dir="auto" value={draft.fullName} onChange={(event) => set('fullName', event.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="edit-phone">{copy.edit.phone}</FieldLabel>
              <Input id="edit-phone" dir="ltr" inputMode="tel" value={draft.phone} onChange={(event) => set('phone', event.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-phone-alt">{copy.edit.phoneAlt}</FieldLabel>
              <Input id="edit-phone-alt" dir="ltr" inputMode="tel" value={draft.phoneAlt} onChange={(event) => set('phoneAlt', event.target.value)} />
            </Field>
          </div>
          {order.delivery.communeId !== null ? (
            <Field>
              <FieldLabel htmlFor="edit-address">{copy.edit.addressLine}</FieldLabel>
              <Input id="edit-address" dir="auto" value={draft.addressLine} onChange={(event) => set('addressLine', event.target.value)} />
            </Field>
          ) : null}
          <ul className="flex flex-col gap-2">
            {order.items.map((item) => {
              const quantity = item.variantId ? (draft.quantities[item.variantId] ?? 0) : item.quantity;
              const variantId = item.variantId;
              return (
                <li key={item.id} className={`flex items-center justify-between gap-2 rounded-md border p-2 text-sm ${quantity === 0 ? 'opacity-50' : ''}`}>
                  <span dir="auto" className="min-w-0 truncate">
                    {item.productTitle}
                    {item.variantTitle ? ` · ${item.variantTitle}` : ''}
                  </span>
                  {variantId ? (
                    <span className="flex shrink-0 items-center gap-1">
                      <Button type="button" size="icon-sm" variant="outline" aria-label={`${copy.edit.quantity} -1`} disabled={quantity <= 1} onClick={() => setQuantity(variantId, quantity - 1)}>
                        <MinusIcon />
                      </Button>
                      <span className="w-6 text-center tabular-nums" aria-label={copy.edit.quantity}>{quantity}</span>
                      <Button type="button" size="icon-sm" variant="outline" aria-label={`${copy.edit.quantity} +1`} disabled={quantity >= MAX_QUANTITY} onClick={() => setQuantity(variantId, quantity + 1)}>
                        <PlusIcon />
                      </Button>
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={copy.edit.remove} onClick={() => setQuantity(variantId, quantity === 0 ? item.quantity : 0)}>
                        <Trash2Icon />
                      </Button>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {!kept ? <p className="text-sm text-destructive">{copy.edit.atLeastOne}</p> : null}
          {removal ? (
            <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
              {fill(copy.edit.discountRemoval, { total: formatPrice(locale, Number(removal.total)) })}
            </p>
          ) : null}
          <Field orientation="horizontal">
            <Checkbox id="edit-reprice" checked={draft.reprice} onCheckedChange={(on) => set('reprice', on === true)} />
            <div>
              <FieldLabel htmlFor="edit-reprice">{copy.edit.reprice}</FieldLabel>
              <FieldDescription>{copy.edit.repriceHint}</FieldDescription>
            </div>
          </Field>
        </div>
        <DialogFooter>
          {removal ? (
            <Button variant="destructive" disabled={save.isPending} onClick={() => save.mutate(true)}>
              {copy.edit.removeDiscountAndSave}
            </Button>
          ) : (
            <Button disabled={!changed || !kept || save.isPending} onClick={() => save.mutate(false)}>
              {copy.edit.save}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
