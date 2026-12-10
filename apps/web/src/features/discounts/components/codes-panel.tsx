'use client';

import type { CouponView, DiscountDetail } from '@nuvora/contracts';
import { CopyIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fill, formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { discountsApi } from '../api';
import { EMPTY_CODE, codeRequestOf, type CodeDraft } from '../discount-form';
import { useDiscountMutation, usesLabel } from './shared';

/** The codes of a code discount: add (typed or generated), copy, stop and resume. */
export const CodesPanel = ({ discount, canWrite }: { discount: DiscountDetail | null; canWrite: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.discounts.codes;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="discount-codes">
      <div className="flex flex-col gap-1">
        <h3 id="discount-codes" className="text-sm font-semibold">
          {copy.title}
        </h3>
        <p className="text-sm text-muted-foreground">{discount ? copy.lead : copy.saveFirst}</p>
      </div>
      {discount ? (
        <>
          {canWrite ? <AddCodeForm discountId={discount.id} /> : null}
          {discount.coupons.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : <CodesTable discountId={discount.id} coupons={discount.coupons} canWrite={canWrite} />}
        </>
      ) : null}
    </section>
  );
};

const AddCodeForm = ({ discountId }: { discountId: string }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.discounts.codes;
  const [draft, setDraft] = useState<CodeDraft>(EMPTY_CODE);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof CodeDraft>(key: K, value: CodeDraft[K]): void => setDraft((current) => ({ ...current, [key]: value }));
  const add = useDiscountMutation(
    (body: NonNullable<ReturnType<typeof codeRequestOf>>) => discountsApi.addCode(discountId, body),
    (coupon) => fill(copy.added, { code: coupon.code }),
    () => {
      setDraft(EMPTY_CODE);
      setTried(false);
    },
  );
  const invalid = tried && codeRequestOf(draft) === null;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setTried(true);
    const body = codeRequestOf(draft);
    if (body) add.mutate(body);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-lg border p-4">
      <Tabs value={draft.mode} onValueChange={(mode) => set('mode', mode === 'typed' ? 'typed' : 'generated')}>
        <TabsList>
          <TabsTrigger value="generated">{copy.generated}</TabsTrigger>
          <TabsTrigger value="typed">{copy.typed}</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="grid gap-4 sm:grid-cols-2">
        {draft.mode === 'typed' ? (
          <Field>
            <FieldLabel htmlFor="code-code">{copy.code}</FieldLabel>
            <Input id="code-code" dir="ltr" className="font-mono uppercase" autoCapitalize="characters" value={draft.code} onChange={(event) => set('code', event.target.value)} aria-invalid={invalid} />
            <FieldDescription>{copy.codeHint}</FieldDescription>
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor="code-source">{copy.source}</FieldLabel>
          <Input id="code-source" dir="auto" value={draft.source} onChange={(event) => set('source', event.target.value)} />
          <FieldDescription>{copy.sourceHint}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="code-limit">{copy.usageLimit}</FieldLabel>
          <Input id="code-limit" dir="ltr" inputMode="numeric" value={draft.usageLimit} onChange={(event) => set('usageLimit', event.target.value.trim())} aria-invalid={invalid} />
          <FieldDescription>{t.admin.discounts.form.limitHint}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="code-expires">{copy.expiresAt}</FieldLabel>
          <Input id="code-expires" type="datetime-local" dir="ltr" value={draft.expiresAt} onChange={(event) => set('expiresAt', event.target.value)} aria-invalid={invalid} />
        </Field>
      </div>
      {invalid ? <FieldError>{copy.invalid}</FieldError> : null}
      <div>
        <Button type="submit" variant="secondary" disabled={add.isPending}>
          {copy.add}
        </Button>
      </div>
    </form>
  );
};

const CodesTable = ({ discountId, coupons, canWrite }: { discountId: string; coupons: readonly CouponView[]; canWrite: boolean }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.discounts.codes;
  const toggle = useDiscountMutation(
    (coupon: CouponView) => discountsApi.updateCode(discountId, coupon.id, { isActive: !coupon.isActive }),
    (coupon) => (coupon.isActive ? copy.resumed : copy.stopped),
  );
  const copyCode = (code: string): void => {
    void navigator.clipboard.writeText(code).then(() => toast.success(copy.copied));
  };

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.columns.code}</TableHead>
            <TableHead className="hidden sm:table-cell">{copy.columns.source}</TableHead>
            <TableHead className="text-end">{copy.columns.uses}</TableHead>
            <TableHead className="hidden sm:table-cell">{copy.columns.expires}</TableHead>
            <TableHead>{copy.columns.status}</TableHead>
            {canWrite ? <TableHead /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {coupons.map((coupon) => (
            <TableRow key={coupon.id}>
              <TableCell>
                <span className="flex items-center gap-1" dir="ltr">
                  <span className="font-mono text-sm font-medium">{coupon.code}</span>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={fill(copy.copy, { code: coupon.code })} onClick={() => copyCode(coupon.code)}>
                    <CopyIcon />
                  </Button>
                </span>
              </TableCell>
              <TableCell className="hidden sm:table-cell" dir="auto">
                {coupon.source ?? '—'}
              </TableCell>
              <TableCell className="text-end tabular-nums">{usesLabel(locale, t.admin.discounts, coupon.usageCount, coupon.usageLimit)}</TableCell>
              <TableCell className="hidden text-muted-foreground sm:table-cell">{coupon.expiresAt ? formatDate(locale, coupon.expiresAt) : copy.never}</TableCell>
              <TableCell>
                <StatusBadge tone={coupon.isActive ? 'success' : 'neutral'}>{coupon.isActive ? copy.active : copy.inactive}</StatusBadge>
              </TableCell>
              {canWrite ? (
                <TableCell className="text-end">
                  <Button type="button" size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate(coupon)}>
                    {coupon.isActive ? copy.stop : copy.resume}
                  </Button>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
