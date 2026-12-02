'use client';

import type { AdminProduct, CategoryAttributeView } from '@nuvora/contracts';
import type { ContentLocale } from '@nuvora/validation';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { QueryError } from '@/features/admin/components/query-error';
import { useCurrentUser } from '@/features/auth/use-session';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { productActions, stockAccess } from '../access';
import {
  categoryAttributes,
  createProduct,
  getProduct,
  listAttributes,
  listCategories,
  putAttributeValues,
  putTranslation,
  removeTranslation,
  saveVariants,
  updateProduct,
} from '../editor/api';
import {
  changedSections,
  draftFromProduct,
  emptyDraft,
  isDirty,
  toAttributeInputs,
  toCreateInput,
  toProductPatch,
  toTranslationInput,
  type ProductDraft,
} from '../editor/draft';
import { toVariantsPayload } from '../editor/matrix';
import { AttributesCard } from './editor/attributes-card';
import { MediaCard } from './editor/media-card';
import { OrganizationCard } from './editor/organization-card';
import { StatusCard } from './editor/status-card';
import { TranslationsCard } from './editor/translations-card';
import { VariantsCard } from './editor/variants-card';
import { NEW_PRODUCT, PRODUCT_PARAM, PRODUCTS_QUERY_KEY, productHref, ProductsScreen } from './products-screen';

const productKey = (id: string) => ['admin-product', id] as const;

/** `?product=<id>` edits a product, `?product=new` creates one, otherwise the list. */
export const ProductsRoute = (): ReactNode => {
  const id = useSearchParams().get(PRODUCT_PARAM);
  if (!id) return <ProductsScreen />;
  return <ProductEditor key={id} id={id === NEW_PRODUCT ? null : id} />;
};

/** Offered attributes of several categories, once each; required wins when any category requires it. */
const mergeOffered = (lists: readonly (readonly CategoryAttributeView[])[]): CategoryAttributeView[] =>
  [
    ...lists
      .flat()
      .reduce(
        (merged, entry) => merged.set(entry.attribute.id, { ...entry, isRequired: entry.isRequired || (merged.get(entry.attribute.id)?.isRequired ?? false) }),
        new Map<string, CategoryAttributeView>(),
      )
      .values(),
  ];

const ProductEditor = ({ id }: { id: string | null }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.catalog.editor;
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const actions = productActions(user);
  const stock = stockAccess(user);

  const product = useQuery({ queryKey: productKey(id ?? NEW_PRODUCT), queryFn: () => getProduct(id ?? ''), enabled: id !== null });
  const categories = useQuery({ queryKey: ['admin-categories'], queryFn: listCategories });
  const attributes = useQuery({ queryKey: ['admin-attributes'], queryFn: listAttributes });

  const [saved, setSaved] = useState<ProductDraft>(emptyDraft);
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  /** The product version the draft was last aligned with, and whether the next one replaces it (after a save). */
  const [syncedWith, setSyncedWith] = useState<string | null>(null);
  const [replaceDraft, setReplaceDraft] = useState(false);
  const loaded = product.data;
  const version = loaded ? `${loaded.id}:${loaded.updatedAt}` : null;

  // A new server version (a save, a media change) becomes the reference; unsaved edits elsewhere are kept.
  if (loaded && version !== syncedWith) {
    const fresh = draftFromProduct(loaded);
    setSyncedWith(version);
    setSaved(fresh);
    if (replaceDraft || !isDirty(draft, saved)) setDraft(fresh);
    setReplaceDraft(false);
  }

  const offeredQueries = useQueries({
    queries: draft.categories.map((category) => ({ queryKey: ['admin-category-attributes', category.id], queryFn: () => categoryAttributes(category.id) })),
  });
  const offered = useMemo(() => mergeOffered(offeredQueries.flatMap((query) => (query.data ? [query.data] : []))), [offeredQueries]);
  const dirty = isDirty(draft, saved);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const listHref = localizePath(locale, '/admin/products');

  const showProduct = (next: AdminProduct): void => {
    queryClient.setQueryData(productKey(next.id), next);
    void queryClient.invalidateQueries({ queryKey: [PRODUCTS_QUERY_KEY] });
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      if (!id) {
        if (!draft.translations.ar) return;
        const created = await createProduct(toCreateInput(draft));
        const withRest = await updateProduct(created.id, toProductPatch(draft));
        showProduct(withRest);
        setSaved(draft);
        toast.success(copy.created);
        router.replace(productHref(locale, created.id));
        return;
      }
      const changed = changedSections(draft, saved);
      const steps: (() => Promise<AdminProduct>)[] = [
        ...changed.translations.map((changedLocale: ContentLocale) => () => {
          const fields = draft.translations[changedLocale];
          return fields ? putTranslation(id, changedLocale, toTranslationInput(fields)) : removeTranslation(id, changedLocale);
        }),
        ...(changed.organization ? [() => updateProduct(id, toProductPatch(draft))] : []),
        ...(changed.matrix ? [() => saveVariants(id, toVariantsPayload(draft.options, draft.rows, { includeStock: stock === 'edit' }))] : []),
        ...(changed.attributes
          ? [() => putAttributeValues(id, toAttributeInputs(
                draft.attributes,
                new Map((attributes.data ?? []).map((attribute) => [attribute.id, attribute.kind])),
                new Set(offered.map((entry) => entry.attribute.id)),
              ),
            )]
          : []),
      ];
      const last = await steps.reduce<Promise<AdminProduct | null>>(async (previous, step) => {
        await previous;
        return step();
      }, Promise.resolve(null));
      setReplaceDraft(true);
      if (last) showProduct(last);
      toast.success(copy.saved);
    } catch (error: unknown) {
      toast.error(errorMessage(error, t.errors));
      // Whatever was saved before the failure is the new reference.
      if (id) void product.refetch();
    } finally {
      setSaving(false);
    }
  };

  const leave = (event: MouseEvent): void => {
    if (dirty && !window.confirm(copy.leaveConfirm)) event.preventDefault();
  };

  if (id && product.isPending) return <Skeleton className="h-160 w-full rounded-xl" />;
  if (id && product.error) return <QueryError error={product.error} onRetry={() => void product.refetch()} />;

  const current = product.data ?? null;
  const levels = new Map((current?.variants ?? []).map((variant) => [variant.id, variant.inventory]));
  // What the categories offer must be known before specifications are saved against it.
  const offerKnown = offeredQueries.every((query) => query.isSuccess);
  const canSave = actions.edit && dirty && !saving && offerKnown && Boolean(draft.translations.ar?.title.trim()) && Boolean(draft.translations.ar?.slug.trim());

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" aria-label={copy.back} render={<Link href={listHref} onClick={leave} />} nativeButton={false}>
            <ArrowLeftIcon className="rtl:rotate-180" />
          </Button>
          <h1 className="type-h1 truncate" dir="auto">{current ? current.translations.ar.title : copy.newTitle}</h1>
          {dirty ? <Badge variant="outline">{copy.unsaved}</Badge> : null}
        </div>
        {actions.edit ? (
          <Button type="button" disabled={!canSave} onClick={() => void save()}>
            {saving ? <Spinner data-icon="inline-start" /> : null}
            {saving ? copy.saving : copy.save}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <TranslationsCard
            value={draft.translations}
            onChange={(changedLocale, fields) => setDraft((previous) => ({ ...previous, translations: { ...previous.translations, [changedLocale]: fields } }))}
          />
          <MediaCard productId={current?.id ?? null} media={current?.media ?? []} onProduct={showProduct} onRemoved={() => void product.refetch()} />
          {current ? (
            <VariantsCard
              options={draft.options}
              rows={draft.rows}
              media={current.media}
              levels={levels}
              onStockChanged={() => void product.refetch()}
              stock={stock}
              skuPrefix={draft.translations.fr?.slug || draft.translations.en?.slug || draft.translations.ar?.slug || ''}
              onChange={(options, rows) => setDraft((previous) => ({ ...previous, options, rows }))}
            />
          ) : null}
          {current ? (
            <AttributesCard
              offered={offered}
              value={draft.attributes}
              onChange={(attributeId, value) => setDraft((previous) => ({ ...previous, attributes: { ...previous.attributes, [attributeId]: value } }))}
            />
          ) : null}
        </div>
        <div className="flex flex-col gap-6">
          {current ? (
            <StatusCard
              product={current}
              attributes={attributes.data ?? []}
              dirty={dirty}
              onProduct={showProduct}
              onDeleted={() => {
                void queryClient.invalidateQueries({ queryKey: [PRODUCTS_QUERY_KEY] });
                router.replace(listHref);
              }}
            />
          ) : null}
          <OrganizationCard
            productId={current?.id ?? null}
            value={draft}
            categories={categories.data ?? []}
            onChange={(patch) => setDraft((previous) => ({ ...previous, ...patch }))}
          />
        </div>
      </div>
    </div>
  );
};
