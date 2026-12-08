'use client';

import type { CategoryNode } from '@nuvora/contracts';
import { CONTENT_LOCALES, type ContentLocale } from '@nuvora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageIcon, PlusIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { usePermission } from '@/features/auth/use-session';
import { FilterSelect } from '@/features/products/components/filter-select';
import { slugify } from '@/features/products/editor/slug';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import {
  createCategory,
  deleteCategory,
  getCategoryAttributes,
  listAttributes,
  listCategories,
  moveCategory,
  setCategoryAttributes,
  updateCategory,
  type CategoryInput,
  type CategoryTranslationInput,
} from '../api';
import { flattenTree, moveTargets } from '../tree';
import { CategoryImageField } from './category-image-field';

const CATEGORIES_KEY = ['admin-categories'] as const;
const ROOT = '__root__';
const DESCRIPTION_ROWS = 3;
/** Indentation of each tree level. */
const INDENT_REM = 1.5;

type TranslationDrafts = Record<ContentLocale, CategoryTranslationInput>;
type Editing = { mode: 'create'; parentId: string | null } | { mode: 'edit'; node: CategoryNode };

const blank = (): CategoryTranslationInput => ({ name: '', slug: '', description: null });

export const CategoriesScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.catalog.categories;
  const canWrite = usePermission('products.write');
  const queryClient = useQueryClient();
  const tree = useQuery({ queryKey: CATEGORIES_KEY, queryFn: listCategories });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [moving, setMoving] = useState<CategoryNode | null>(null);
  const [removing, setRemoving] = useState<{ node: CategoryNode; force: boolean } | null>(null);
  const [attributesOf, setAttributesOf] = useState<CategoryNode | null>(null);
  const refresh = (): void => void queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY });

  const remove = useMutation({
    mutationFn: ({ node, force }: { node: CategoryNode; force: boolean }) => deleteCategory(node.id, force),
    onSuccess: () => {
      toast.success(copy.deleted);
      setRemoving(null);
      refresh();
    },
    onError: (error, variables) => {
      if (error instanceof ApiError && error.code === 'category_not_empty' && !variables.force) {
        setRemoving({ node: variables.node, force: true });
        return;
      }
      toast.error(errorMessage(error, t.errors));
      setRemoving(null);
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={copy.title}
        lead={copy.lead}
        actions={
          canWrite ? (
            <Button onClick={() => setEditing({ mode: 'create', parentId: null })}>
              <PlusIcon data-icon="inline-start" />
              {copy.create}
            </Button>
          ) : null
        }
      />
      {tree.isPending ? <Skeleton className="h-64 w-full rounded-xl" /> : null}
      {tree.error ? <QueryError error={tree.error} onRetry={() => void tree.refetch()} /> : null}
      {tree.data && tree.data.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
      <ul className="flex flex-col divide-y rounded-lg border">
        {flattenTree(tree.data ?? []).map(({ node, depth }) => (
          <li key={node.id} className="flex flex-wrap items-center gap-2 p-3" style={{ paddingInlineStart: `${1 + depth * INDENT_REM}rem` }}>
            <span aria-hidden className="relative flex aspect-[4/3] w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
              {node.imageUrl ? <CloudImage src={node.imageUrl} alt="" fill sizes="40px" className="object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" />}
            </span>
            <span className="font-medium" dir="auto">{node.translations.ar.name}</span>
            <span className="font-mono text-xs text-muted-foreground" dir="ltr">{node.translations.ar.slug}</span>
            {node.isActive ? null : <Badge variant="outline">{copy.inactive}</Badge>}
            <span className="text-xs text-muted-foreground tabular-nums">{fill(copy.products, { count: formatNumber(locale, node.productCount) })}</span>
            {canWrite ? (
              <span className="ms-auto flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing({ mode: 'create', parentId: node.id })}>{copy.addChild}</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing({ mode: 'edit', node })}>{copy.edit}</Button>
                <Button size="sm" variant="ghost" onClick={() => setMoving(node)}>{copy.move}</Button>
                <Button size="sm" variant="ghost" onClick={() => setAttributesOf(node)}>{copy.attributes}</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving({ node, force: false })}>{copy.delete}</Button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>

      {editing ? <CategoryDialog editing={editing} onClose={() => setEditing(null)} onSaved={refresh} /> : null}
      {moving ? <MoveDialog node={moving} tree={tree.data ?? []} onClose={() => setMoving(null)} onSaved={refresh} /> : null}
      {attributesOf ? <CategoryAttributesDialog node={attributesOf} onClose={() => setAttributesOf(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={copy.delete}
        description={removing?.force ? copy.forceConfirm : copy.deleteConfirm}
        confirmLabel={copy.delete}
        destructive
        isPending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
};

type CategoryDialogProps = { editing: Editing; onClose: () => void; onSaved: () => void };

const CategoryDialog = ({ editing, onClose, onSaved }: CategoryDialogProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.categories;
  const languages = t.admin.catalog.editor.languages;
  const existing = editing.mode === 'edit' ? editing.node : null;
  const [drafts, setDrafts] = useState<TranslationDrafts>(() => ({
    ar: existing ? { ...existing.translations.ar } : blank(),
    fr: existing?.translations.fr ? { ...existing.translations.fr } : blank(),
    en: existing?.translations.en ? { ...existing.translations.en } : blank(),
  }));
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);

  const optional = (value: CategoryTranslationInput): CategoryTranslationInput | null =>
    value.name.trim() && value.slug.trim() ? { name: value.name.trim(), slug: value.slug.trim(), description: value.description?.trim() || null } : null;

  const save = useMutation({
    mutationFn: async () => {
      const translations: CategoryInput['translations'] = {
        ar: { name: drafts.ar.name.trim(), slug: drafts.ar.slug.trim(), description: drafts.ar.description?.trim() || null },
        fr: optional(drafts.fr),
        en: optional(drafts.en),
      };
      if (existing) return updateCategory(existing.id, { isActive, translations });
      const parentId = editing.mode === 'create' ? editing.parentId : null;
      return createCategory({
        ...(parentId ? { parentId } : {}),
        isActive,
        translations: { ar: translations.ar, ...(translations.fr ? { fr: translations.fr } : {}), ...(translations.en ? { en: translations.en } : {}) },
      });
    },
    onSuccess: () => {
      toast.success(copy.saved);
      onSaved();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const set = (locale: ContentLocale, patch: Partial<CategoryTranslationInput>): void => setDrafts((current) => ({ ...current, [locale]: { ...current[locale], ...patch } }));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{existing ? copy.edit : copy.create}</DialogTitle>
        </DialogHeader>
        <FieldGroup>
          {CONTENT_LOCALES.map((locale) => {
            const dir = locale === 'ar' ? 'rtl' : 'ltr';
            return (
              <fieldset key={locale} className="flex flex-col gap-2 rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">{languages[locale]}{locale === 'ar' ? ` (${t.admin.catalog.editor.required})` : ''}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor={`category-${locale}-name`}>{copy.name}</FieldLabel>
                    <Input id={`category-${locale}-name`} dir={dir} value={drafts[locale].name} onChange={(event) => set(locale, { name: event.target.value })} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`category-${locale}-slug`}>{copy.slug}</FieldLabel>
                    <Input
                      id={`category-${locale}-slug`}
                      dir="ltr"
                      className="font-mono"
                      value={drafts[locale].slug}
                      placeholder={slugify(drafts[locale].name)}
                      onChange={(event) => set(locale, { slug: event.target.value.toLowerCase() })}
                    />
                  </Field>
                </div>
                <Field>
                  <FieldLabel htmlFor={`category-${locale}-description`}>{copy.description}</FieldLabel>
                  <Textarea id={`category-${locale}-description`} dir={dir} rows={DESCRIPTION_ROWS} value={drafts[locale].description ?? ''} onChange={(event) => set(locale, { description: event.target.value })} />
                </Field>
              </fieldset>
            );
          })}
          {existing ? <CategoryImageField category={existing} onChanged={onSaved} /> : <p className="text-sm text-muted-foreground">{copy.imageAfterCreate}</p>}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={isActive} onCheckedChange={setIsActive} />
            {copy.active}
          </label>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{copy.cancel}</Button>
          <Button disabled={save.isPending || !drafts.ar.name.trim() || !drafts.ar.slug.trim()} onClick={() => save.mutate()}>{copy.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

type MoveDialogProps = { node: CategoryNode; tree: readonly CategoryNode[]; onClose: () => void; onSaved: () => void };

const MoveDialog = ({ node, tree, onClose, onSaved }: MoveDialogProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.categories;
  const [target, setTarget] = useState<string>(node.parentId ?? ROOT);
  const move = useMutation({
    mutationFn: () => moveCategory(node.id, target === ROOT ? null : target),
    onSuccess: () => {
      toast.success(copy.saved);
      onSaved();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });
  const options = [{ value: ROOT, label: copy.root }, ...moveTargets(tree, node.id).map(({ node: entry, depth }) => ({ value: entry.id, label: `${'— '.repeat(depth)}${entry.translations.ar.name}` }))];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.move}</DialogTitle>
          <DialogDescription dir="auto">{node.translations.ar.name}</DialogDescription>
        </DialogHeader>
        <FilterSelect id="category-move-target" label={copy.moveTo} value={target} options={options} onChange={(value) => setTarget(value || ROOT)} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{copy.cancel}</Button>
          <Button disabled={move.isPending} onClick={() => move.mutate()}>{copy.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const CategoryAttributesDialog = ({ node, onClose }: { node: CategoryNode; onClose: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.categories;
  const all = useQuery({ queryKey: ['admin-attributes'], queryFn: listAttributes });
  const offered = useQuery({ queryKey: ['admin-category-attributes', node.id], queryFn: () => getCategoryAttributes(node.id) });
  const queryClient = useQueryClient();
  const [own, setOwn] = useState<Map<string, boolean> | null>(null);
  const inherited = new Set((offered.data ?? []).filter((entry) => entry.inheritedFrom !== null).map((entry) => entry.attribute.id));
  const current = own ?? new Map((offered.data ?? []).filter((entry) => entry.inheritedFrom === null).map((entry) => [entry.attribute.id, entry.isRequired]));

  const save = useMutation({
    mutationFn: () => setCategoryAttributes(node.id, [...current.entries()].map(([attributeId, isRequired], position) => ({ attributeId, isRequired, position }))),
    onSuccess: () => {
      toast.success(copy.saved);
      void queryClient.invalidateQueries({ queryKey: ['admin-category-attributes'] });
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const toggle = (id: string, on: boolean): void => {
    const next = new Map(current);
    if (on) next.set(id, false);
    else next.delete(id);
    setOwn(next);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{copy.attributesTitle}</DialogTitle>
          <DialogDescription>{copy.attributesLead}</DialogDescription>
        </DialogHeader>
        {all.data && all.data.length === 0 ? <p className="text-sm text-muted-foreground">{copy.noAttributes}</p> : null}
        <ul className="flex flex-col gap-2">
          {(all.data ?? []).map((attribute) => (
            <li key={attribute.id} className="flex flex-wrap items-center gap-2 text-sm">
              <Checkbox
                id={`own-${attribute.id}`}
                checked={current.has(attribute.id) || inherited.has(attribute.id)}
                disabled={inherited.has(attribute.id)}
                onCheckedChange={(on) => toggle(attribute.id, on === true)}
              />
              <label htmlFor={`own-${attribute.id}`} className="flex-1" dir="auto">{attribute.labelAr}</label>
              {inherited.has(attribute.id) ? <Badge variant="outline">{copy.inherited}</Badge> : null}
              {current.has(attribute.id) ? (
                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Checkbox checked={current.get(attribute.id) ?? false} onCheckedChange={(on) => setOwn(new Map(current).set(attribute.id, on === true))} />
                  {copy.required}
                </label>
              ) : null}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{copy.cancel}</Button>
          <Button disabled={save.isPending || offered.isPending} onClick={() => save.mutate()}>{copy.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
