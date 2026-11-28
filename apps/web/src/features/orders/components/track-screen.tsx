'use client';

import type { OrderTrackingView } from '@nuvora/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { fill, formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { trackFailureOf } from '../model';
import { trackOrder } from '../orders-client';
import { ItemsAndTotals, OrderStatusBadge, ParcelPanel, StatusTimeline } from './order-parts';

/** Track by order number and phone: the limited view, or one message for "no match" (never which part was wrong). */
export const TrackScreen = ({ initialOrderNumber }: { initialOrderNumber: string }): ReactNode => {
  const { t } = useI18n();
  const copy = t.orderPage.track;
  const [orderNumber, setOrderNumber] = useState(initialOrderNumber);
  const [phone, setPhone] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [view, setView] = useState<OrderTrackingView | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFailure(null);
    setPending(true);
    try {
      setView(await trackOrder(orderNumber.trim(), phone));
    } catch (error: unknown) {
      const kind = trackFailureOf(error);
      if (kind === 'not_found') setFailure(copy.notFound);
      else if (kind === 'too_many') setFailure(copy.tooMany);
      else setFailure(errorMessage(error, t.errors));
    } finally {
      setPending(false);
    }
  };

  if (view) return <TrackingResult view={view} onAnother={() => { setView(null); setPhone(''); }} />;

  return (
    <form onSubmit={(event) => void submit(event)} className="mx-auto flex w-full max-w-md flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="type-h1">{copy.title}</h1>
        <p className="text-muted-foreground">{copy.lead}</p>
      </div>
      {failure ? <FormMessage tone="error">{failure}</FormMessage> : null}
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="track-order-number">{copy.orderNumber}</FieldLabel>
          <Input id="track-order-number" value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} dir="ltr" autoComplete="off" required />
          <FieldDescription>{copy.orderNumberHint}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="track-phone">{copy.phone}</FieldLabel>
          <Input id="track-phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" value={phone} onChange={(event) => setPhone(event.target.value)} required />
        </Field>
      </FieldGroup>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? <Spinner data-icon="inline-start" /> : null}
        {pending ? copy.submitting : copy.submit}
      </Button>
    </form>
  );
};

const TrackingResult = ({ view, onAnother }: { view: OrderTrackingView; onAnother: () => void }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.orderPage;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="type-h1" dir="ltr">{view.orderNumber}</h1>
          <OrderStatusBadge status={view.status} />
        </div>
        <p className="text-sm text-muted-foreground">{fill(copy.placedOn, { date: formatDate(locale, view.createdAt) })}</p>
        <p className="text-sm text-muted-foreground">
          {fill(copy.track.wilaya, { wilaya: view.wilayaName })} · {copy.delivery[view.deliveryMode]} · <span dir="ltr">{fill(copy.track.phoneShown, { phone: view.maskedPhone })}</span>
        </p>
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex flex-col gap-8">
          <ParcelPanel shipment={view.shipment} />
          <ItemsAndTotals items={view.items} totals={view} />
        </div>
        <aside className="flex flex-col gap-6">
          <StatusTimeline entries={view.timeline} />
          <Button type="button" variant="outline" onClick={onAnother}>{copy.track.another}</Button>
        </aside>
      </div>
    </div>
  );
};
