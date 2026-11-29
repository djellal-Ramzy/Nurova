'use client';

import { CANCEL_REASONS, RETURN_REASONS, type AdminOrderDetail, type OrderAction } from '@nuvora/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { FilterSelect } from '@/features/products/components/filter-select';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { ordersApi, ordersKeys } from '../api';
import { actionButtons, isStaleOrder, needsComment, type ActionKind } from '../model';
import { orderErrorMessage } from './order-detail-screen';

const COMMENT_MAX_LENGTH = 500;

type OrderActionDialogProps = { order: AdminOrderDetail; action: OrderAction | null; onClose: () => void; onStale: () => void };

/** Applies one status change: asks for a reason (cancel, return) or a comment (confirming a held order) when the API needs one. */
export const OrderActionDialog = ({ order, action, onClose, onStale }: OrderActionDialogProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.orders;
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const kind = action ? actionButtons([action])[0]?.kind : null;
  const commentRequired = action ? needsComment(order, action) : false;

  const close = (): void => {
    setReason('');
    setComment('');
    onClose();
  };

  const apply = useMutation({
    mutationFn: (chosen: OrderAction) =>
      ordersApi.transition(order.id, { action: chosen, expectedVersion: order.version, ...(reason ? { reasonCode: reason } : {}), ...(comment.trim() ? { comment: comment.trim() } : {}) }),
    onSuccess: (updated) => {
      client.setQueryData(ordersKeys.detail(order.id), updated);
      void client.invalidateQueries({ queryKey: ordersKeys.all });
      toast.success(copy.actionDialog.done);
      close();
    },
    onError: (error) => {
      if (isStaleOrder(error)) {
        close();
        onStale();
        return;
      }
      toast.error(orderErrorMessage(error, t));
    },
  });

  const reasonChoices: Partial<Record<ActionKind, { value: string; label: string }[]>> = {
    reason_cancel: CANCEL_REASONS.map((value) => ({ value, label: copy.cancelReasons[value] })),
    reason_return: RETURN_REASONS.map((value) => ({ value, label: copy.returnReasons[value] })),
  };
  const reasons = (kind && reasonChoices[kind]) ?? [];
  const ready = (reasons.length === 0 || reason !== '') && (!commentRequired || comment.trim() !== '');

  return (
    <Dialog open={action !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action ? fill(copy.actionDialog.title, { action: copy.actions[action], order: order.orderNumber }) : ''}</DialogTitle>
          {commentRequired ? <DialogDescription>{copy.actionDialog.heldComment}</DialogDescription> : null}
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {reasons.length > 0 ? <FilterSelect id="order-action-reason" label={copy.actionDialog.reason} value={reason} options={reasons} onChange={setReason} /> : null}
          <Field>
            <FieldLabel htmlFor="order-action-comment">{copy.actionDialog.comment}</FieldLabel>
            <Textarea id="order-action-comment" dir="auto" maxLength={COMMENT_MAX_LENGTH} value={comment} onChange={(event) => setComment(event.target.value)} aria-required={commentRequired} />
          </Field>
        </div>
        <DialogFooter>
          <Button disabled={!ready || apply.isPending} variant={action === 'cancel' ? 'destructive' : 'default'} onClick={() => action && apply.mutate(action)}>
            {copy.actionDialog.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
