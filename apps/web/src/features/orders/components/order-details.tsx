'use client';

import { CUSTOMER_CANCEL_REASONS, type CustomerCancelReason, type OrderPublicView } from '@nuvora/contracts';
import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { fill, formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { canShowCancel, isTooLateToCancel } from '../model';
import { ItemsAndTotals, OrderStatusBadge, StatusTimeline } from './order-parts';

const SELECT_CLASS = 'h-10 w-full rounded-md border bg-background px-3 text-sm';
/** Unicode left-to-right isolate: an order number keeps its order inside Arabic text. */
const LRI = '⁦';
const PDI = '⁩';
const isolateLtr = (text: string): string => `${LRI}${text}${PDI}`;

const isCancelReason = (value: string): value is CustomerCancelReason => (CUSTOMER_CANCEL_REASONS as readonly string[]).includes(value);

type OrderDetailsProps = {
  initialView: OrderPublicView;
  /** Guest (through this app's route handler) or signed-in account (customer API). */
  cancel: (reason: CustomerCancelReason | undefined) => Promise<OrderPublicView>;
  /** Shown above the order, e.g. a back link. */
  header?: ReactNode;
};

/** The whole order for its customer: status, history, items, delivery, and cancel while it is allowed. */
export const OrderDetails = ({ initialView, cancel, header }: OrderDetailsProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.orderPage;
  const [view, setView] = useState(initialView);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const delivery = view.delivery;

  return (
    <div className="flex flex-col gap-8">
      {header}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="type-h1">{fill(copy.title, { number: isolateLtr(view.orderNumber) })}</h1>
          <OrderStatusBadge status={view.status} />
        </div>
        <p className="text-sm text-muted-foreground">{fill(copy.placedOn, { date: formatDate(locale, view.createdAt) })}</p>
      </div>
      {message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex flex-col gap-8">
          <ItemsAndTotals items={view.items} totals={view} />
          <section className="flex flex-col gap-1 text-sm" aria-labelledby="order-delivery">
            <h2 id="order-delivery" className="mb-1 font-semibold">{copy.delivery.title}</h2>
            <p>{copy.delivery[delivery.mode]}</p>
            {delivery.providerName ? <p className="text-muted-foreground">{fill(copy.delivery.carrier, { name: delivery.providerName })}</p> : null}
            {delivery.stopDesk ? <p className="text-muted-foreground">{fill(copy.delivery.stopDesk, { name: delivery.stopDesk.name })}</p> : null}
            <p className="mt-2">{delivery.fullName}</p>
            <p dir="ltr" className="self-start tabular-nums">{delivery.phone}{delivery.phoneAlt ? ` · ${delivery.phoneAlt}` : ''}</p>
            <p>{[delivery.addressLine, delivery.communeName, delivery.wilayaName].filter(Boolean).join(locale === 'ar' ? '، ' : ', ')}</p>
          </section>
          {view.note ? (
            <section className="flex flex-col gap-1 text-sm">
              <h2 className="font-semibold">{copy.note}</h2>
              <p className="whitespace-pre-line text-muted-foreground" dir="auto">{view.note}</p>
            </section>
          ) : null}
        </div>
        <aside className="flex flex-col gap-6">
          <StatusTimeline entries={view.timeline} />
          {canShowCancel(view) ? (
            <CancelOrder
              onConfirm={async (reason) => {
                try {
                  setView(await cancel(reason));
                  setMessage({ tone: 'info', text: copy.cancel.done });
                } catch (error: unknown) {
                  setMessage({ tone: 'error', text: isTooLateToCancel(error) ? copy.cancel.tooLate : errorMessage(error, t.errors) });
                  if (isTooLateToCancel(error)) setView({ ...view, canCancel: false });
                }
              }}
            />
          ) : null}
        </aside>
      </div>
    </div>
  );
};

/** Cancel with an optional reason; the dialog stays open while the request runs. */
const CancelOrder = ({ onConfirm }: { onConfirm: (reason: CustomerCancelReason | undefined) => Promise<void> }): ReactNode => {
  const { t } = useI18n();
  const copy = t.orderPage.cancel;
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [reason, setReason] = useState<CustomerCancelReason | ''>('');

  const confirm = async (): Promise<void> => {
    setPending(true);
    await onConfirm(reason || undefined);
    setPending(false);
    setOpen(false);
  };

  return (
    <>
      <Button type="button" variant="outline" className="text-destructive" onClick={() => setOpen(true)}>{copy.action}</Button>
      <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.title}</AlertDialogTitle>
            <AlertDialogDescription>{copy.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <label className="flex flex-col gap-1.5 text-sm">
            {copy.reason}
            <select className={SELECT_CLASS} value={reason} onChange={(event) => setReason(isCancelReason(event.target.value) ? event.target.value : '')} disabled={pending}>
              <option value="" />
              {CUSTOMER_CANCEL_REASONS.map((code) => (
                <option key={code} value={code}>{copy.reasons[code]}</option>
              ))}
            </select>
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{copy.keep}</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void confirm()} disabled={pending}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {copy.confirm}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
