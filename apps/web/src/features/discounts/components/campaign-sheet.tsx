'use client';

import { CAMPAIGN_TARGETS, CAMPAIGN_VALUE_TYPES } from '@nuvora/validation';
import type { CampaignDetail, CategoryNode } from '@nuvora/contracts';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLinkIcon, ImageIcon, ImageUpIcon, Trash2Icon, XIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { QueryError } from '@/features/admin/components/query-error';
import { formatMoney } from '@/features/analytics/format';
import { listCategories } from '@/features/catalog-structure/api';
import { listProducts } from '@/features/products/api';
import { getProduct, uploadToStorage } from '@/features/products/editor/api';
import { FilterSelect } from '@/features/products/components/filter-select';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { localizePath, type Locale } from '@/i18n/config';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { discountsApi, discountsKeys } from '../api';
import { EMPTY_CAMPAIGN, campaignProblems, campaignRequestOf, draftOfCampaign, suggestedSlug, type CampaignDraft, type CampaignProblem } from '../campaign-form';
import { discountErrorMessage, useDiscountMutation } from './shared';

export type CampaignTarget = { mode: 'create' } | { mode: 'edit'; id: string };

const FORM_ID = 'campaign-form';
const CATEGORIES_KEY = ['admin-categories'] as const;
const SEARCH_DEBOUNCE_MS = 300;
const SEARCH_PAGE_SIZE = 8;
const INDENT_REM = 1.25;
const ACCEPTED_IMAGES = 'image/jpeg,image/png,image/webp';

type SheetProps = { target: CampaignTarget | null; onTargetChange: (target: CampaignTarget | null) => void; canWrite: boolean };

/** A seasonal campaign in a side sheet. Closing with unsaved changes asks first. */
export const CampaignSheet = ({ target, onTargetChange, canWrite }: SheetProps): ReactNode => {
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
  return (
    <>
      <Sheet open={target !== null} onOpenChange={(open) => (open ? undefined : requestClose())}>
        <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
          {target ? <SheetBody key={target.mode === 'edit' ? target.id : 'new'} target={target} canWrite={canWrite} onDirtyChange={setDirty} onCancel={requestClose} onClose={close} onCreated={(id) => onTargetChange({ mode: 'edit', id })} /> : null}
        </SheetContent>
      </Sheet>
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={copy.discardTitle} description={copy.discardLead} confirmLabel={copy.discard} onConfirm={close} isPending={false} destructive />
    </>
  );
};

type BodyProps = { target: CampaignTarget; canWrite: boolean; onDirtyChange: (dirty: boolean) => void; onCancel: () => void; onClose: () => void; onCreated: (id: string) => void };

const SheetBody = ({ target, ...props }: BodyProps): ReactNode => {
  const id = target.mode === 'edit' ? target.id : null;
  const detail = useQuery({ queryKey: discountsKeys.detail(id ?? ''), queryFn: () => discountsApi.detail(id ?? ''), enabled: id !== null });
  if (id === null) return <CampaignForm detail={null} {...props} />;
  if (detail.error) return <div className="p-6"><QueryError error={detail.error} onRetry={() => void detail.refetch()} /></div>;
  if (!detail.data) return <div className="flex flex-col gap-4 p-6"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-96 w-full" /></div>;
  return detail.data.kind === 'campaign' ? <CampaignForm detail={detail.data} {...props} /> : null;
};

type FormProps = Omit<BodyProps, 'target'> & { detail: CampaignDetail | null };

const CampaignForm = ({ detail, canWrite, onDirtyChange, onCancel, onClose, onCreated }: FormProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.discounts;
  const form = copy.campaigns.form;
  const [baseline, setBaseline] = useState<CampaignDraft>(() => (detail ? draftOfCampaign(detail) : EMPTY_CAMPAIGN));
  const [draft, setDraft] = useState<CampaignDraft>(baseline);
  const [tried, setTried] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const set = <K extends keyof CampaignDraft>(key: K, value: CampaignDraft[K]): void => setDraft((current) => ({ ...current, [key]: value }));
  const problems = tried ? campaignProblems(draft) : [];
  const has = (field: CampaignProblem): boolean => problems.includes(field);
  const error = (field: CampaignProblem): ReactNode => (has(field) ? <FieldError>{copy.campaigns.problems[field]}</FieldError> : null);
  const suggestion = draft.slug === '' ? suggestedSlug(draft) : '';

  const save = useDiscountMutation(
    (body: NonNullable<ReturnType<typeof campaignRequestOf>>) => (detail ? discountsApi.updateCampaign(detail.id, body) : discountsApi.createCampaign(body)),
    () => (detail ? form.saved : form.created),
    (saved) => {
      setBaseline(draft);
      setTried(false);
      if (!detail) onCreated(saved.id);
    },
  );
  const remove = useDiscountMutation(() => discountsApi.remove(detail?.id ?? ''), () => form.deleted, onClose);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setTried(true);
    const body = campaignRequestOf(draft);
    if (body) save.mutate(body);
  };

  const text = (field: 'name' | 'titleAr' | 'titleFr' | 'titleEn', dir: 'rtl' | 'ltr' | 'auto', hint?: string): ReactNode => (
    <Field>
      <FieldLabel htmlFor={`campaign-${field}`}>{copy.form[field]}</FieldLabel>
      <Input id={`campaign-${field}`} dir={dir} value={draft[field]} onChange={(event) => set(field, event.target.value)} aria-invalid={has(field)} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {error(field)}
    </Field>
  );
  const date = (field: 'startsAt' | 'endsAt'): ReactNode => (
    <Field>
      <FieldLabel htmlFor={`campaign-${field}`}>{copy.form[field]}</FieldLabel>
      <Input id={`campaign-${field}`} type="datetime-local" dir="ltr" value={draft[field]} onChange={(event) => set(field, event.target.value)} aria-invalid={has(field)} />
      {error(field)}
    </Field>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetHeader className="border-b pe-12">
        <SheetTitle dir="auto">{detail ? fill(form.editTitle, { name: detail.name }) : form.newTitle}</SheetTitle>
        <SheetDescription>{detail ? fill(form.results, { units: formatNumber(locale, detail.units), sales: formatMoney(locale, detail.sales) }) : form.lead}</SheetDescription>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto p-6">
        <form id={FORM_ID} onSubmit={submit} noValidate>
          <fieldset disabled={!canWrite} className="grid gap-5 sm:grid-cols-2">
            {text('name', 'auto')}
            {text('titleAr', 'rtl')}
            {text('titleFr', 'ltr')}
            {text('titleEn', 'ltr', copy.form.titleEnHint)}
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="campaign-slug">{form.slug}</FieldLabel>
              <span className="flex flex-wrap items-center gap-2">
                <Input id="campaign-slug" dir="ltr" className="max-w-xs font-mono" value={draft.slug} onChange={(event) => set('slug', event.target.value.trim().toLowerCase())} aria-invalid={has('slug')} />
                {suggestion ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => set('slug', suggestion)}>
                    {fill(form.suggest, { slug: suggestion })}
                  </Button>
                ) : null}
                {detail ? (
                  <Link href={localizePath(locale, `/offers/${detail.slug}`)} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
                    <ExternalLinkIcon aria-hidden className="size-3.5" />
                    {copy.campaigns.viewPage}
                  </Link>
                ) : null}
              </span>
              <FieldDescription>{fill(form.slugHint, { slug: draft.slug || '…' })}</FieldDescription>
              {error('slug')}
            </Field>
            <FilterSelect id="campaign-kind" label={copy.form.valueType} value={draft.valueType} options={CAMPAIGN_VALUE_TYPES.map((valueType) => ({ value: valueType, label: copy.valueTypes[valueType] }))} onChange={(valueType) => set('valueType', valueType || 'percentage')} />
            <Field>
              <FieldLabel htmlFor="campaign-value">{draft.valueType === 'percentage' ? form.percentValue : form.amountValue}</FieldLabel>
              <Input id="campaign-value" dir="ltr" inputMode="decimal" value={draft.value} onChange={(event) => set('value', event.target.value.trim())} aria-invalid={has('value')} />
              {error('value')}
            </Field>
            <div className="flex flex-col gap-3 sm:col-span-2">
              <FilterSelect id="campaign-target" label={form.target} value={draft.target} options={CAMPAIGN_TARGETS.map((target) => ({ value: target, label: copy.campaigns.targets[target] }))} onChange={(target) => set('target', target || 'store')} />
              {draft.target === 'categories' ? <CategoryPicker value={draft.categoryIds} onChange={(ids) => set('categoryIds', ids)} /> : null}
              {draft.target === 'products' ? <ProductPicker value={draft.productIds} onChange={(ids) => set('productIds', ids)} /> : null}
              {draft.target === 'categories' ? error('categoryIds') : null}
              {draft.target === 'products' ? error('productIds') : null}
            </div>
            {date('startsAt')}
            {date('endsAt')}
            <p className="-mt-3 text-xs text-muted-foreground sm:col-span-2">{form.datesHint}</p>
            <Field orientation="horizontal" className="sm:col-span-2">
              <Switch id="campaign-countdown" checked={draft.showCountdown} onCheckedChange={(on) => set('showCountdown', on)} />
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor="campaign-countdown">{form.showCountdown}</FieldLabel>
                <FieldDescription>{form.showCountdownHint}</FieldDescription>
              </div>
            </Field>
            <Field orientation="horizontal" className="sm:col-span-2">
              <Switch id="campaign-active" checked={draft.isActive} onCheckedChange={(on) => set('isActive', on)} />
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor="campaign-active">{copy.form.isActive}</FieldLabel>
                <FieldDescription>{copy.form.isActiveHint}</FieldDescription>
              </div>
            </Field>
          </fieldset>
        </form>
        {detail ? <BannerField campaign={detail} canWrite={canWrite} /> : <p className="text-sm text-muted-foreground">{form.bannerSaveFirst}</p>}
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
        <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={fill(form.deleteTitle, { name: detail.name })} description={form.deleteLead} confirmLabel={copy.form.delete} onConfirm={() => remove.mutate(undefined)} isPending={remove.isPending} destructive />
      ) : null}
    </div>
  );
};

type FlatCategory = { id: string; name: string; depth: number };

const nameIn = (locale: Locale, node: CategoryNode): string => node.translations[locale]?.name ?? node.translations.ar.name;

const flatten = (locale: Locale, nodes: readonly CategoryNode[], depth = 0): FlatCategory[] =>
  nodes.flatMap((node) => [{ id: node.id, name: nameIn(locale, node), depth }, ...flatten(locale, node.children, depth + 1)]);

/** The category tree with a box per category; a chosen category covers its sub-categories. */
const CategoryPicker = ({ value, onChange }: { value: readonly string[]; onChange: (ids: string[]) => void }): ReactNode => {
  const { locale, t } = useI18n();
  const tree = useQuery({ queryKey: CATEGORIES_KEY, queryFn: listCategories });
  const toggle = (id: string, on: boolean): void => onChange(on ? [...value, id] : value.filter((chosen) => chosen !== id));
  if (tree.error) return <QueryError error={tree.error} onRetry={() => void tree.refetch()} />;
  if (!tree.data) return <Skeleton className="h-40 w-full" />;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        {t.admin.discounts.campaigns.form.categoriesHint} · {fill(t.admin.discounts.campaigns.form.chosen, { count: formatNumber(locale, value.length) })}
      </p>
      <ul className="max-h-64 overflow-y-auto rounded-lg border p-2">
        {flatten(locale, tree.data).map((category) => (
          <li key={category.id} style={{ paddingInlineStart: `${category.depth * INDENT_REM}rem` }}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted/60">
              <Checkbox checked={value.includes(category.id)} onCheckedChange={(on) => toggle(category.id, on === true)} />
              <span dir="auto">{category.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Products found by title or SKU, added one by one; the chosen ones show as removable chips. */
const ProductPicker = ({ value, onChange }: { value: readonly string[]; onChange: (ids: string[]) => void }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.discounts.campaigns.form;
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => {
    const timer = setTimeout(() => setSearch(draft.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft]);
  const results = useQuery({
    queryKey: ['discount-product-search', search],
    queryFn: () => listProducts({ q: search, sort: 'title', order: 'asc', page: 1, pageSize: SEARCH_PAGE_SIZE }),
    enabled: search !== '',
  });
  // Chosen products read from a saved campaign arrive as ids: their titles are fetched once.
  const missing = value.filter((id) => !(id in names));
  const fetched = useQueries({ queries: missing.map((id) => ({ queryKey: ['admin-product', id], queryFn: () => getProduct(id) })) });
  const titleOf = (id: string): string | null => names[id] ?? fetched.find((query) => query.data?.id === id)?.data?.translations.ar.title ?? null;

  return (
    <div className="flex flex-col gap-3">
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {value.map((id) => {
            const title = titleOf(id);
            return (
              <li key={id} className="flex items-center gap-1 rounded-full border bg-muted/40 py-0.5 ps-3 pe-1 text-sm">
                {title === null ? <Skeleton className="h-4 w-24" /> : <span dir="auto">{title}</span>}
                <Button type="button" variant="ghost" size="icon-xs" aria-label={fill(copy.remove, { name: title ?? id })} onClick={() => onChange(value.filter((chosen) => chosen !== id))}>
                  <XIcon />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <Field>
        <FieldLabel htmlFor="campaign-product-search">{copy.productsSearch}</FieldLabel>
        <Input id="campaign-product-search" type="search" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={copy.productsSearchPlaceholder} />
        <FieldDescription>{fill(copy.chosen, { count: formatNumber(locale, value.length) })}</FieldDescription>
      </Field>
      {results.isFetching ? <Skeleton className="h-20 w-full" /> : null}
      {results.data && results.data.items.length === 0 ? <p className="text-sm text-muted-foreground">{copy.noMatch}</p> : null}
      {results.data && results.data.items.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {results.data.items.map((product) => (
            <li key={product.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span dir="auto" className="min-w-0 truncate">
                {product.title}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={value.includes(product.id)}
                onClick={() => {
                  setNames((current) => ({ ...current, [product.id]: product.title }));
                  onChange([...value, product.id]);
                }}
              >
                {copy.add}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

/** Sign, upload straight to storage, then attach the verified upload. Saved at once, apart from the form. */
const BannerField = ({ campaign, canWrite }: { campaign: CampaignDetail; canWrite: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.discounts.campaigns.form;
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const settle = (message: string) => async (): Promise<void> => {
    toast.success(message);
    await client.invalidateQueries({ queryKey: discountsKeys.all });
  };
  const onError = (error: unknown): void => void toast.error(discountErrorMessage(error, t));
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const signature = await discountsApi.signBanner();
      await uploadToStorage(signature, file);
      return discountsApi.setBanner(campaign.id, signature.publicId);
    },
    onSuccess: settle(copy.bannerSaved),
    onError,
  });
  const remove = useMutation({ mutationFn: () => discountsApi.clearBanner(campaign.id), onSuccess: settle(copy.bannerRemoved), onError });
  const busy = upload.isPending || remove.isPending;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="campaign-banner">
      <h3 id="campaign-banner" className="text-sm font-semibold">
        {copy.banner}
      </h3>
      <span className="relative flex aspect-[3/1] w-full items-center justify-center overflow-hidden rounded-lg border bg-muted">
        {campaign.bannerUrl ? <CloudImage src={campaign.bannerUrl} alt={copy.bannerAlt} fill sizes="640px" className="object-cover" /> : <ImageIcon aria-hidden className="size-8 text-muted-foreground" />}
        {busy ? (
          <span className="absolute inset-0 flex items-center justify-center gap-2 bg-background/70 text-sm">
            <Spinner />
            {upload.isPending ? copy.uploading : null}
          </span>
        ) : null}
      </span>
      <p className="text-xs text-muted-foreground">{copy.bannerHint}</p>
      {canWrite ? (
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept={ACCEPTED_IMAGES}
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared so choosing the same file again still fires a change.
              if (input.current) input.current.value = '';
              if (file) upload.mutate(file);
            }}
          />
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            <ImageUpIcon data-icon="inline-start" aria-hidden />
            {copy.upload}
          </Button>
          {campaign.bannerUrl ? (
            <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => remove.mutate()}>
              <Trash2Icon data-icon="inline-start" aria-hidden />
              {copy.removeBanner}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};
