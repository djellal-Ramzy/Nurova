'use client';

import { BASKET_VALUE_TYPES, DISCOUNT_METHODS } from '@nuvora/validation';
import type { DiscountDetail } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { QueryError } from '@/features/admin/components/query-error';
import { formatMoney } from '@/features/analytics/format';
import { FilterSelect } from '@/features/products/components/filter-select';
import { fill, formatDate, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { discountsApi, discountsKeys } from '../api';
import { EMPTY_DISCOUNT, discountProblems, discountRequestOf, draftOfDiscount, showsCap, showsValue, type DiscountDraft, type DiscountField } from '../discount-form';
import { CodesPanel } from './codes-panel';
import { useDiscountMutation } from './shared';

export type SheetTarget = { mode: 'create' } | { mode: 'edit'; id: string };

const FORM_ID = 'discount-form';

type SheetProps = { target: SheetTarget | null; onTargetChange: (target: SheetTarget | null) => void; canWrite: boolean };

/** A basket discount in a side sheet: its form, then its codes and the orders that used it. Closing with unsaved changes asks first. */
export const DiscountSheet = ({ target, onTargetChange, canWrite }: SheetProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.discounts.form;
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const close = (): void => {
    setDirty(false);
    setConfirming(false);
    onTargetChange(null);
  };
  const requestClose = (): void => {
    if (dirty) setConfirming(true);
    else close();
  };
  const bodyKey = target?.mode === 'edit' ? target.id : 'new';

  return (
    <>
      <Sheet open={target !== null} onOpenChange={(open) => (open ? undefined : requestClose())}>
        <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
          {target ? <SheetBody key={bodyKey} target={target} canWrite={canWrite} onDirtyChange={setDirty} onCancel={requestClose} onClose={close} onCreated={(id) => onTargetChange({ mode: 'edit', id })} /> : null}
        </SheetContent>
      </Sheet>
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={copy.discardTitle} description={copy.discardLead} confirmLabel={copy.discard} onConfirm={close} isPending={false} destructive />
    </>
  );
};

type BodyProps = { target: SheetTarget; canWrite: boolean; onDirtyChange: (dirty: boolean) => void; onCancel: () => void; onClose: () => void; onCreated: (id: string) => void };

const SheetBody = ({ target, ...props }: BodyProps): ReactNode => {
  const id = target.mode === 'edit' ? target.id : null;
  const detail = useQuery({ queryKey: discountsKeys.detail(id ?? ''), queryFn: () => discountsApi.detail(id ?? ''), enabled: id !== null });
  if (id === null) return <DiscountForm detail={null} {...props} />;
  if (detail.error) return <div className="p-6"><QueryError error={detail.error} onRetry={() => void detail.refetch()} /></div>;
  if (!detail.data) return <div className="flex flex-col gap-4 p-6"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-96 w-full" /></div>;
  return detail.data.kind === 'basket' ? <DiscountForm detail={detail.data} {...props} /> : null;
};

type FormProps = Omit<BodyProps, 'target'> & { detail: DiscountDetail | null };

const DiscountForm = ({ detail, canWrite, onDirtyChange, onCancel, onClose, onCreated }: FormProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.discounts;
  const [baseline, setBaseline] = useState<DiscountDraft>(() => (detail ? draftOfDiscount(detail) : EMPTY_DISCOUNT));
  const [draft, setDraft] = useState<DiscountDraft>(baseline);
  const [tried, setTried] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const set = <K extends DiscountField>(key: K, value: DiscountDraft[K]): void => setDraft((current) => ({ ...current, [key]: value }));
  const problems = tried ? discountProblems(draft) : [];
  const has = (field: DiscountField): boolean => problems.includes(field);
  const error = (field: DiscountField): ReactNode => (has(field) ? <FieldError>{copy.problems[field]}</FieldError> : null);

  const save = useDiscountMutation(
    (body: NonNullable<ReturnType<typeof discountRequestOf>>) => (detail ? discountsApi.update(detail.id, body) : discountsApi.create(body)),
    () => (detail ? copy.form.saved : copy.form.created),
    (saved) => {
      setBaseline(draft);
      setTried(false);
      if (!detail) onCreated(saved.id);
    },
  );
  const remove = useDiscountMutation(() => discountsApi.remove(detail?.id ?? ''), () => copy.form.deleted, onClose);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setTried(true);
    const body = discountRequestOf(draft);
    if (body) save.mutate(body);
  };

  const text = (field: 'name' | 'titleAr' | 'titleFr' | 'titleEn', dir: 'rtl' | 'ltr' | 'auto', hint?: string): ReactNode => (
    <Field>
      <FieldLabel htmlFor={`discount-${field}`}>{copy.form[field]}</FieldLabel>
      <Input id={`discount-${field}`} dir={dir} value={draft[field]} onChange={(event) => set(field, event.target.value)} aria-invalid={has(field)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {error(field)}
    </Field>
  );
  const number = (field: 'value' | 'maxDiscountAmount' | 'minSubtotal' | 'usageLimit' | 'usageLimitPerCustomer' | 'priority', label: string, hint?: string): ReactNode => (
    <Field>
      <FieldLabel htmlFor={`discount-${field}`}>{label}</FieldLabel>
      <Input id={`discount-${field}`} dir="ltr" inputMode="decimal" value={draft[field]} onChange={(event) => set(field, event.target.value.trim())} aria-invalid={has(field)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {error(field)}
    </Field>
  );
  const date = (field: 'startsAt' | 'endsAt'): ReactNode => (
    <Field>
      <FieldLabel htmlFor={`discount-${field}`}>{copy.form[field]}</FieldLabel>
      <Input id={`discount-${field}`} type="datetime-local" dir="ltr" value={draft[field]} onChange={(event) => set(field, event.target.value)} aria-invalid={has(field)} />
      <FieldDescription>{copy.form.datesHint}</FieldDescription>
      {error(field)}
    </Field>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetHeader className="border-b pe-12">
        <SheetTitle dir="auto">{detail ? fill(copy.form.editTitle, { name: detail.name }) : copy.form.newTitle}</SheetTitle>
        <SheetDescription>{detail ? fill(copy.form.results, { uses: formatNumber(locale, detail.uses), sales: formatMoney(locale, detail.sales) }) : copy.form.lead}</SheetDescription>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto p-6">
        {detail && detail.uses > 0 ? <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">{fill(copy.form.usedNote, { count: formatNumber(locale, detail.uses) })}</p> : null}
        <form id={FORM_ID} onSubmit={submit} noValidate>
          <fieldset disabled={!canWrite} className="grid gap-5 sm:grid-cols-2">
            {text('name', 'auto')}
            {text('titleAr', 'rtl')}
            {text('titleFr', 'ltr')}
            {text('titleEn', 'ltr', copy.form.titleEnHint)}
            <div className="flex flex-col gap-1 sm:col-span-2">
              <FilterSelect id="discount-method" label={copy.form.method} value={draft.method} options={DISCOUNT_METHODS.map((method) => ({ value: method, label: copy.methods[method] }))} onChange={(method) => set('method', method || 'code')} />
              <p className="text-xs text-muted-foreground">{copy.form.methodHint}</p>
            </div>
            <FilterSelect id="discount-kind" label={copy.form.valueType} value={draft.valueType} options={BASKET_VALUE_TYPES.map((valueType) => ({ value: valueType, label: copy.valueTypes[valueType] }))} onChange={(valueType) => set('valueType', valueType || 'percentage')} />
            {showsValue(draft.valueType) ? number('value', draft.valueType === 'percentage' ? copy.form.percentValue : copy.form.amountValue) : <p className="self-end text-sm text-muted-foreground">{copy.form.freeShippingNote}</p>}
            {showsCap(draft.valueType) ? number('maxDiscountAmount', copy.form.cap, copy.form.capHint) : null}
            {number('minSubtotal', copy.form.minSubtotal, copy.form.limitHint)}
            {date('startsAt')}
            {date('endsAt')}
            {number('usageLimit', copy.form.usageLimit, copy.form.limitHint)}
            {number('usageLimitPerCustomer', copy.form.usageLimitPerCustomer, copy.form.limitHint)}
            {number('priority', copy.form.priority, copy.form.priorityHint)}
            <Field orientation="horizontal" className="sm:col-span-2">
              <Checkbox id="discount-first-order" checked={draft.firstOrderOnly} onCheckedChange={(on) => set('firstOrderOnly', on === true)} />
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor="discount-first-order">{copy.form.firstOrderOnly}</FieldLabel>
                <FieldDescription>{copy.form.firstOrderOnlyHint}</FieldDescription>
              </div>
            </Field>
            <Field orientation="horizontal" className="sm:col-span-2">
              <Switch id="discount-active" checked={draft.isActive} onCheckedChange={(on) => set('isActive', on)} />
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor="discount-active">{copy.form.isActive}</FieldLabel>
                <FieldDescription>{copy.form.isActiveHint}</FieldDescription>
              </div>
            </Field>
          </fieldset>
        </form>
        {draft.method === 'code' ? <CodesPanel discount={detail} canWrite={canWrite} /> : <p className="text-sm text-muted-foreground">{copy.codes.automatic}</p>}
        {detail ? <OrdersPanel id={detail.id} /> : null}
      </div>
      <SheetFooter className="flex-row justify-between gap-2 border-t">
        {detail && canWrite ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}>
            {copy.form.delete}
          </Button>
        ) : (
          <span />
        )}
        <span className="flex gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            {copy.form.cancel}
          </Button>
          {canWrite ? (
            <Button type="submit" form={FORM_ID} disabled={save.isPending}>
              {detail ? copy.form.save : copy.form.create}
            </Button>
          ) : null}
        </span>
      </SheetFooter>
      {detail ? (
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={fill(copy.form.deleteTitle, { name: detail.name })}
          description={copy.form.deleteLead}
          confirmLabel={copy.form.delete}
          onConfirm={() => remove.mutate(undefined)}
          isPending={remove.isPending}
          destructive
        />
      ) : null}
    </div>
  );
};

const OrdersPanel = ({ id }: { id: string }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.discounts.orders;
  const statuses: Readonly<Record<string, string>> = t.admin.orders.statuses;
  const [page, setPage] = useState(1);
  const orders = useQuery({ queryKey: discountsKeys.orders(id, page), queryFn: () => discountsApi.orders(id, page) });
  const lastPage = orders.data ? Math.max(1, Math.ceil(orders.data.total / orders.data.pageSize)) : 1;
  return (
    <section className="flex flex-col gap-3" aria-labelledby="discount-orders">
      <h3 id="discount-orders" className="text-sm font-semibold">
        {copy.title}
      </h3>
      {orders.isPending ? <Skeleton className="h-24 w-full" /> : null}
      {orders.error ? <QueryError error={orders.error} onRetry={() => void orders.refetch()} /> : null}
      {orders.data?.items.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
      {orders.data && orders.data.items.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.columns.order}</TableHead>
                <TableHead>{copy.columns.date}</TableHead>
                <TableHead>{copy.columns.status}</TableHead>
                <TableHead className="text-end">{copy.columns.total}</TableHead>
                <TableHead className="text-end">{copy.columns.amount}</TableHead>
                <TableHead>{copy.columns.code}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.data.items.map((row) => (
                <TableRow key={row.orderNumber}>
                  <TableCell dir="ltr" className="text-start tabular-nums">{row.orderNumber}</TableCell>
                  <TableCell className="text-muted-foreground">{formatDate(locale, row.createdAt)}</TableCell>
                  <TableCell>{statuses[row.status] ?? row.status}</TableCell>
                  <TableCell className="text-end whitespace-nowrap tabular-nums">{formatMoney(locale, row.total)}</TableCell>
                  <TableCell className="text-end whitespace-nowrap tabular-nums">{formatMoney(locale, row.amount)}</TableCell>
                  <TableCell dir="ltr" className="text-start font-mono text-xs">{row.code ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {lastPage > 1 ? (
        <span className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {t.admin.discounts.previous}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
            {t.admin.discounts.next}
          </Button>
        </span>
      ) : null}
    </section>
  );
};
