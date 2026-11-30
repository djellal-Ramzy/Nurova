'use client';

import { CUSTOMER_RETURN_REASONS, type AdminOrderDetail, type CreateReturnRequest, type CustomerReturnReason } from '@nuvora/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FilterSelect } from '@/features/products/components/filter-select';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { returnsApi, returnsKeys } from '../api';
import { clampQuantity, customerReturnRequestOf, EMPTY_CUSTOMER_RETURN, parcelReturnRequestOf, type CustomerReturnDraft } from '../model';
import { returnErrorMessage, returnHref } from './returns-screen';

const NOTE_MAX_LENGTH = 1000;

type RecordReturnDialogProps = { order: AdminOrderDetail; open: boolean; onClose: () => void };

/**
 * Records a return from the order page. A parcel coming back brings every
 * shipped line (nothing to choose); a delivered customer chooses lines,
 * quantities and a reason. Then opens the return to receive it.
 */
export const RecordReturnDialog = ({ order, open, onClose }: RecordReturnDialogProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.returns;
  const client = useQueryClient();
  const router = useRouter();
  const parcel = order.status === 'returning';
  const [draft, setDraft] = useState<CustomerReturnDraft>(EMPTY_CUSTOMER_RETURN);
  const request: CreateReturnRequest | null = parcel ? parcelReturnRequestOf(draft) : customerReturnRequestOf(draft);

  const close = (): void => {
    setDraft(EMPTY_CUSTOMER_RETURN);
    onClose();
  };

  const record = useMutation({
    mutationFn: (body: CreateReturnRequest) => returnsApi.create(order.id, body),
    onSuccess: (created) => {
      void client.invalidateQueries({ queryKey: returnsKeys.all });
      void client.invalidateQueries({ queryKey: ['admin-orders'] });
      toast.success(copy.record.done);
      close();
      router.push(returnHref(locale, created.id));
    },
    onError: (error) => toast.error(returnErrorMessage(error, t)),
  });

  const lines = order.items.filter((item) => item.returnableQty > 0);
  const reasons = CUSTOMER_RETURN_REASONS.map((value) => ({ value, label: copy.reasons[value] }));

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{fill(copy.record.title, { order: order.orderNumber })}</DialogTitle>
          <DialogDescription>{parcel ? copy.record.parcelLead : copy.record.customerLead}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {parcel ? null : (
            <>
              <FilterSelect<CustomerReturnReason> id="return-reason" label={copy.record.reason} value={draft.reason} options={reasons} anyLabel={copy.choose} onChange={(reason) => setDraft((current) => ({ ...current, reason }))} />
              {lines.map((item) => (
                <Field key={item.id}>
                  <FieldLabel htmlFor={`return-qty-${item.id}`}>
                    <span dir="auto">{[item.productTitle, item.variantTitle].filter(Boolean).join(' — ')}</span>
                  </FieldLabel>
                  <Input
                    id={`return-qty-${item.id}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={item.returnableQty}
                    value={draft.quantities[item.id] ?? 0}
                    onChange={(event) => setDraft((current) => ({ ...current, quantities: { ...current.quantities, [item.id]: clampQuantity(event.target.valueAsNumber, item) } }))}
                  />
                  <FieldDescription>{fill(copy.record.available, { count: item.returnableQty })}</FieldDescription>
                </Field>
              ))}
            </>
          )}
          <Field>
            <FieldLabel htmlFor="return-note">{copy.record.note}</FieldLabel>
            <Textarea id="return-note" dir="auto" maxLength={NOTE_MAX_LENGTH} value={draft.note} onChange={(event) => setDraft((current) => ({ ...current, note: event.target.value }))} />
          </Field>
        </div>
        <DialogFooter>
          <Button disabled={!request || record.isPending} onClick={() => request && record.mutate(request)}>
            {copy.record.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
