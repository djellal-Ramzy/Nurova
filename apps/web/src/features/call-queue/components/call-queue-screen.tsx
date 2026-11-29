'use client';

import { CANCEL_REASONS, type CallOutcome, type ConfirmationQueueItem } from '@nuvora/contracts';
import { useMutation } from '@tanstack/react-query';
import { ExternalLinkIcon, PhoneIcon } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useReducer, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { orderErrorMessage } from '@/features/orders-admin/components/order-detail-screen';
import { orderHref } from '@/features/orders-admin/components/orders-screen';
import { errorCodeOf } from '@/features/orders-admin/model';
import { FilterSelect } from '@/features/products/components/filter-select';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatDateTime, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { callQueueApi } from '../api';
import { callbackPreset, callProblem, callRequestOf, EMPTY_DRAFT, OUTCOME_KEYS, outcomeForCode, queueReducer, type CallDraft, type CallProblem } from '../model';

const NOTE_MAX_LENGTH = 2000;
/** Locks that no longer belong to the caller: fetch the next order instead of insisting. */
const LOST_LOCK_CODES: ReadonlySet<string> = new Set(['not_locked', 'not_awaiting_confirmation']);

const queueErrorMessage = (error: unknown, t: Dictionary): string => {
  const code = errorCodeOf(error);
  const known = t.admin.callQueue.errors as Readonly<Record<string, string>>;
  return code && known[code] ? known[code] : orderErrorMessage(error, t);
};

/** Staff confirmation by phone, one order at a time (spec §7.1). Number keys pick the outcome, Ctrl+Enter saves and loads the next order. */
export const CallQueueScreen = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.callQueue;
  const [phase, dispatch] = useReducer(queueReducer, { kind: 'idle' });

  const claim = useMutation({
    mutationFn: callQueueApi.next,
    onSuccess: (item) => dispatch({ type: 'claimed', item, at: Date.now() }),
    onError: (error) => {
      toast.error(queueErrorMessage(error, t));
      dispatch({ type: 'released' });
    },
  });
  const { mutate: claimNext } = claim;

  // Every move to "loading" (take, recorded call, lost lock) asks the API for the next order.
  useEffect(() => {
    if (phase.kind === 'loading') claimNext();
  }, [phase.kind, claimNext]);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      {phase.kind === 'idle' ? (
        <Button size="lg" className="self-start" onClick={() => dispatch({ type: 'take' })}>
          <PhoneIcon data-icon="inline-start" />
          {copy.start}
        </Button>
      ) : null}
      {phase.kind === 'loading' ? <Skeleton className="h-96 w-full rounded-xl" /> : null}
      {phase.kind === 'empty' ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">{copy.empty}</p>
          <Button variant="outline" onClick={() => dispatch({ type: 'take' })}>{copy.checkAgain}</Button>
        </div>
      ) : null}
      {phase.kind === 'calling' ? (
        <CallSheet
          key={phase.item.orderId}
          item={phase.item}
          startedAt={phase.startedAt}
          onRecorded={() => dispatch({ type: 'call_recorded' })}
          onReleased={() => dispatch({ type: 'released' })}
          onLost={() => dispatch({ type: 'lost' })}
        />
      ) : null}
    </div>
  );
};

type CallSheetProps = { item: ConfirmationQueueItem; startedAt: number; onRecorded: () => void; onReleased: () => void; onLost: () => void };

const CallSheet = ({ item, startedAt, onRecorded, onReleased, onLost }: CallSheetProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.callQueue;
  const orders = t.admin.orders;
  const canOpenOrder = hasPermission(useCurrentUser(), 'orders.read');
  const [draft, setDraft] = useState<CallDraft>(EMPTY_DRAFT);
  const [problem, setProblem] = useState<CallProblem | null>(null);
  const set = <K extends keyof CallDraft>(key: K, value: CallDraft[K]): void => {
    setProblem(null);
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const record = useMutation({
    mutationFn: () => callQueueApi.recordCall(item.orderId, callRequestOf(draft, startedAt, Date.now())),
    onSuccess: (result) => {
      toast.success(result.cancelledAsUnreachable ? copy.savedUnreachable : copy.saved);
      onRecorded();
    },
    onError: (error) => {
      const code = errorCodeOf(error);
      toast.error(queueErrorMessage(error, t));
      if (code && LOST_LOCK_CODES.has(code)) onLost();
    },
  });

  const release = useMutation({
    mutationFn: () => callQueueApi.release(item.orderId),
    onSuccess: () => {
      toast.success(copy.released);
      onReleased();
    },
    onError: (error) => {
      toast.error(queueErrorMessage(error, t));
      onReleased();
    },
  });

  // Checked when saving: a callback chosen minutes ago may be in the past by now.
  const submit = useCallback((): void => {
    const found = callProblem(draft, item, Date.now());
    setProblem(found);
    if (found === null && !record.isPending) record.mutate();
  }, [draft, item, record]);

  // Number keys choose the outcome (outside text fields); Ctrl/⌘+Enter saves from anywhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        submit();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const outcome = outcomeForCode(event.code);
      if (outcome) set('outcome', outcome);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [submit]);

  const price = (value: string): string => formatPrice(locale, Number(value));

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="flex flex-col gap-6 lg:col-span-3">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="tabular-nums" dir="ltr">{item.orderNumber}</CardTitle>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">{fill(copy.attempt, { attempt: item.attemptCount + 1, max: item.maxAttempts })}</Badge>
              <Badge variant="outline">{fill(copy.lockedUntil, { time: formatDateTime(locale, item.lockedUntil) })}</Badge>
              {item.held ? <Badge variant="destructive">{copy.held}</Badge> : null}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            {item.held ? (
              <Alert>
                <AlertDescription>{copy.heldHint}{item.holdReason ? ` (${item.holdReason})` : ''}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div dir="auto" className="text-base font-semibold">{item.customer.fullName}</div>
                <div dir="ltr" className="text-lg tabular-nums">{item.customer.phone}</div>
                {item.customer.phoneAlt ? <div dir="ltr" className="tabular-nums text-muted-foreground">{item.customer.phoneAlt}</div> : null}
              </div>
              <div className="flex gap-2">
                <Button render={<a href={`tel:${item.customer.phone}`} />} nativeButton={false}>
                  <PhoneIcon data-icon="inline-start" />
                  {copy.call}
                </Button>
                {canOpenOrder ? (
                  <Button variant="outline" render={<Link href={orderHref(locale, item.orderId)} target="_blank" />} nativeButton={false}>
                    <ExternalLinkIcon data-icon="inline-start" />
                    {copy.openOrder}
                  </Button>
                ) : null}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{orders.detail.delivery}</div>
              <div>{orders.deliveryModes[item.delivery.mode]} · {[item.delivery.wilayaName, item.delivery.communeName].filter(Boolean).join(' · ')}</div>
              {item.delivery.stopDeskName ? <div>{item.delivery.stopDeskName}</div> : null}
              {item.delivery.addressLine ? <div dir="auto">{item.delivery.addressLine}</div> : null}
            </div>
            <ul className="flex flex-col gap-1 border-t pt-3">
              {item.items.map((line) => (
                <li key={`${line.sku}-${line.title}`} className="flex justify-between gap-2">
                  <span dir="auto">{line.quantity} × {line.title}{line.variantTitle ? ` · ${line.variantTitle}` : ''}</span>
                  <span className="tabular-nums">{price(line.lineTotal)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-2 border-t pt-2 font-semibold">
                <span>{orders.detail.cod}</span>
                <span className="tabular-nums">{price(item.codAmount)}</span>
              </li>
            </ul>
            {item.customerNote ? (
              <div className="rounded-md bg-muted/50 p-3">
                <div className="text-xs text-muted-foreground">{orders.detail.customerNote}</div>
                <p dir="auto">{item.customerNote}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{copy.previousCalls}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {item.calls.length === 0 ? <p className="text-muted-foreground">{copy.noCalls}</p> : null}
            {item.calls.map((call) => (
              <div key={call.attemptNo}>
                <div className="font-medium">{fill(orders.timeline.call, { attempt: call.attemptNo, outcome: (orders.timeline.callOutcomes as Readonly<Record<string, string>>)[call.outcome] ?? call.outcome })}</div>
                <div className="text-muted-foreground">
                  {[formatDateTime(locale, call.at), call.agentName, call.note].filter(Boolean).join(' · ')}
                </div>
              </div>
            ))}
            {item.notes.length > 0 ? <div className="mt-2 text-xs text-muted-foreground">{copy.notes}</div> : null}
            {item.notes.map((note) => (
              <p key={`${note.at}-${note.body}`} dir="auto">
                {note.body} <span className="text-muted-foreground">· {[note.authorName, formatDateTime(locale, note.at)].filter(Boolean).join(' · ')}</span>
              </p>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>{copy.outcome}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={copy.outcome}>
            {OUTCOME_KEYS.map(({ key, outcome }) => (
              <OutcomeButton key={outcome} outcome={outcome} shortcut={key} selected={draft.outcome === outcome} label={(orders.timeline.callOutcomes as Readonly<Record<CallOutcome, string>>)[outcome]} shortcutLabel={fill(copy.shortcut, { key })} onSelect={() => set('outcome', outcome)} />
            ))}
          </div>
          {draft.outcome === 'callback' ? (
            <Field>
              <FieldLabel htmlFor="call-callback">{copy.callbackAt}</FieldLabel>
              <Input id="call-callback" type="datetime-local" dir="ltr" value={draft.callbackAt} onChange={(event) => set('callbackAt', event.target.value)} />
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => set('callbackAt', callbackPreset('in_one_hour', Date.now()))}>{copy.inOneHour}</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => set('callbackAt', callbackPreset('tomorrow_morning', Date.now()))}>{copy.tomorrowMorning}</Button>
              </div>
            </Field>
          ) : null}
          {draft.outcome === 'cancelled' ? (
            <FilterSelect id="call-cancel-reason" label={copy.cancelReason} value={draft.cancelReason} options={CANCEL_REASONS.map((reason) => ({ value: reason, label: orders.cancelReasons[reason] }))} onChange={(reason) => set('cancelReason', reason)} />
          ) : null}
          <Field>
            <FieldLabel htmlFor="call-note">{copy.note}</FieldLabel>
            <Textarea id="call-note" dir="auto" maxLength={NOTE_MAX_LENGTH} placeholder={copy.notePlaceholder} value={draft.note} onChange={(event) => set('note', event.target.value)} />
          </Field>
          {problem ? <p className="text-sm text-destructive" role="alert">{copy.problems[problem]}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={submit} disabled={record.isPending}>
              {copy.submit}
              <kbd className="ms-2 hidden text-xs opacity-70 sm:inline" dir="ltr">{copy.submitHint}</kbd>
            </Button>
            <Button variant="ghost" disabled={release.isPending || record.isPending} onClick={() => release.mutate()}>{copy.release}</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

type OutcomeButtonProps = { outcome: CallOutcome; shortcut: string; selected: boolean; label: string; shortcutLabel: string; onSelect: () => void };

const OutcomeButton = ({ outcome, shortcut, selected, label, shortcutLabel, onSelect }: OutcomeButtonProps): ReactNode => (
  <Button
    type="button"
    role="radio"
    aria-checked={selected}
    variant={selected ? 'default' : 'outline'}
    className="justify-between"
    data-outcome={outcome}
    onClick={onSelect}
  >
    <span>{label}</span>
    <kbd className="rounded border px-1 text-xs opacity-70" aria-label={shortcutLabel}>{shortcut}</kbd>
  </Button>
);
