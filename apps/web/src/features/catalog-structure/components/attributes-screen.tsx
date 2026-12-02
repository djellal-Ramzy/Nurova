'use client';

import { ATTRIBUTE_KINDS, type AttributeDefinitionView } from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, XIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { usePermission } from '@/features/auth/use-session';
import { FilterSelect } from '@/features/products/components/filter-select';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { addAttributeOption, createAttribute, deleteAttribute, deleteAttributeOption, listAttributes, updateAttribute } from '../api';
import { EMPTY_ATTRIBUTE_FORM, LIST_KINDS, toAttributePayload, type AttributeForm, type AttributeOptionForm } from '../attribute-form';

const ATTRIBUTES_KEY = ['admin-attributes'] as const;
const BLANK_OPTION: AttributeOptionForm = { code: '', labelAr: '', labelFr: '', labelEn: '' };

const formOf = (attribute: AttributeDefinitionView): AttributeForm => ({
  code: attribute.code,
  kind: attribute.kind,
  unit: attribute.unit ?? '',
  filterable: attribute.filterable,
  labelAr: attribute.labelAr,
  labelFr: attribute.labelFr ?? '',
  labelEn: attribute.labelEn ?? '',
  options: attribute.options.map((option) => ({ code: option.code, labelAr: option.labelAr, labelFr: option.labelFr ?? '', labelEn: option.labelEn ?? '' })),
});

export const AttributesScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.catalog.attributes;
  const canWrite = usePermission('products.write');
  const queryClient = useQueryClient();
  const attributes = useQuery({ queryKey: ATTRIBUTES_KEY, queryFn: listAttributes });
  const [editing, setEditing] = useState<AttributeDefinitionView | 'new' | null>(null);
  const [removing, setRemoving] = useState<AttributeDefinitionView | null>(null);
  const refresh = (): void => void queryClient.invalidateQueries({ queryKey: ATTRIBUTES_KEY });

  const toggleActive = useMutation({
    mutationFn: (attribute: AttributeDefinitionView) => updateAttribute(attribute.id, { isActive: !attribute.isActive }),
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });
  const remove = useMutation({
    mutationFn: (attribute: AttributeDefinitionView) => deleteAttribute(attribute.id),
    onSuccess: () => {
      toast.success(copy.deleted);
      setRemoving(null);
      refresh();
    },
    onError: (error) => {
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
            <Button onClick={() => setEditing('new')}>
              <PlusIcon data-icon="inline-start" />
              {copy.create}
            </Button>
          ) : null
        }
      />
      {attributes.isPending ? <Skeleton className="h-64 w-full rounded-xl" /> : null}
      {attributes.error ? <QueryError error={attributes.error} onRetry={() => void attributes.refetch()} /> : null}
      {attributes.data && attributes.data.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
      {attributes.data && attributes.data.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.columns.name}</TableHead>
              <TableHead>{copy.columns.code}</TableHead>
              <TableHead>{copy.columns.kind}</TableHead>
              <TableHead className="text-end">{copy.columns.options}</TableHead>
              <TableHead>{copy.columns.filter}</TableHead>
              <TableHead>{copy.columns.status}</TableHead>
              {canWrite ? <TableHead /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {attributes.data.map((attribute) => (
              <TableRow key={attribute.id}>
                <TableCell className="font-medium" dir="auto">{attribute.labelAr}</TableCell>
                <TableCell className="font-mono text-xs" dir="ltr">{attribute.code}</TableCell>
                <TableCell>{copy.kinds[attribute.kind]}{attribute.unit ? ` (${attribute.unit})` : ''}</TableCell>
                <TableCell className="text-end tabular-nums">{LIST_KINDS.includes(attribute.kind) ? formatNumber(locale, attribute.options.length) : '—'}</TableCell>
                <TableCell>{attribute.filterable ? copy.yes : copy.no}</TableCell>
                <TableCell>
                  <Badge variant={attribute.isActive ? 'secondary' : 'outline'}>{attribute.isActive ? copy.active : copy.inactive}</Badge>
                </TableCell>
                {canWrite ? (
                  <TableCell className="text-end">
                    <span className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(attribute)}>{copy.edit}</Button>
                      <Button size="sm" variant="ghost" disabled={toggleActive.isPending} onClick={() => toggleActive.mutate(attribute)}>
                        {attribute.isActive ? copy.deactivate : copy.activate}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving(attribute)}>{copy.delete}</Button>
                    </span>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {editing ? <AttributeDialog attribute={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={copy.delete}
        description={copy.deleteConfirm}
        confirmLabel={copy.delete}
        destructive
        isPending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
};

type AttributeDialogProps = { attribute: AttributeDefinitionView | null; onClose: () => void; onSaved: () => void };

const AttributeDialog = ({ attribute, onClose, onSaved }: AttributeDialogProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.attributes;
  const [form, setForm] = useState<AttributeForm>(() => (attribute ? formOf(attribute) : EMPTY_ATTRIBUTE_FORM));
  const set = (patch: Partial<AttributeForm>): void => setForm((current) => ({ ...current, ...patch }));
  const setOption = (index: number, patch: Partial<AttributeOptionForm>): void =>
    set({ options: form.options.map((option, position) => (position === index ? { ...option, ...patch } : option)) });

  const save = useMutation({
    mutationFn: async () => {
      if (!attribute) return createAttribute(toAttributePayload(form));
      const payload = toAttributePayload(form);
      await updateAttribute(attribute.id, { unit: payload.unit, filterable: payload.filterable, labelAr: payload.labelAr, labelFr: payload.labelFr, labelEn: payload.labelEn });
      // Choices are added and removed one by one; one that products use stays (the API refuses).
      const wanted = new Set((payload.options ?? []).map((option) => option.code));
      const known = new Set(attribute.options.map((option) => option.code));
      await attribute.options
        .filter((option) => !wanted.has(option.code))
        .reduce<Promise<void>>(async (previous, option) => {
          await previous;
          await deleteAttributeOption(attribute.id, option.id);
        }, Promise.resolve());
      await (payload.options ?? [])
        .filter((option) => !known.has(option.code))
        .reduce<Promise<void>>(async (previous, option) => {
          await previous;
          await addAttributeOption(attribute.id, option);
        }, Promise.resolve());
      return null;
    },
    onSuccess: () => {
      toast.success(copy.saved);
      onSaved();
      onClose();
    },
    onError: (error) => {
      toast.error(errorMessage(error, t.errors));
      onSaved();
    },
  });

  const isList = LIST_KINDS.includes(form.kind);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{attribute ? copy.edit : copy.create}</DialogTitle>
        </DialogHeader>
        <FieldGroup>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="attribute-code">{copy.code}</FieldLabel>
              <Input id="attribute-code" dir="ltr" className="font-mono" disabled={attribute !== null} value={form.code} onChange={(event) => set({ code: event.target.value.toLowerCase() })} />
              <FieldDescription>{copy.codeHint}</FieldDescription>
            </Field>
            <Field>
              <FilterSelect
                id="attribute-kind"
                label={copy.kind}
                value={form.kind}
                options={ATTRIBUTE_KINDS.map((kind) => ({ value: kind, label: copy.kinds[kind] }))}
                onChange={(kind) => attribute === null && kind && set({ kind })}
              />
              <FieldDescription>{copy.kindHint}</FieldDescription>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="attribute-label-ar">{copy.labelAr}</FieldLabel>
              <Input id="attribute-label-ar" dir="rtl" value={form.labelAr} onChange={(event) => set({ labelAr: event.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="attribute-label-fr">{copy.labelFr}</FieldLabel>
              <Input id="attribute-label-fr" dir="ltr" value={form.labelFr} onChange={(event) => set({ labelFr: event.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="attribute-label-en">{copy.labelEn}</FieldLabel>
              <Input id="attribute-label-en" dir="ltr" value={form.labelEn} onChange={(event) => set({ labelEn: event.target.value })} />
            </Field>
          </div>
          {form.kind === 'number' ? (
            <Field>
              <FieldLabel htmlFor="attribute-unit">{copy.unit}</FieldLabel>
              <Input id="attribute-unit" dir="ltr" className="w-32" value={form.unit} onChange={(event) => set({ unit: event.target.value })} />
            </Field>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={form.filterable} onCheckedChange={(filterable) => set({ filterable })} />
            {copy.filterable}
          </label>
          {isList ? (
            <fieldset className="flex flex-col gap-2 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">{copy.options}</legend>
              {form.options.map((option, index) => (
                <div key={index} className="grid grid-cols-[repeat(4,minmax(0,1fr))_auto] gap-2">
                  <Input aria-label={copy.optionCode} placeholder={copy.optionCode} dir="ltr" className="font-mono" value={option.code} onChange={(event) => setOption(index, { code: event.target.value.toLowerCase() })} />
                  <Input aria-label={copy.optionLabelAr} placeholder={copy.optionLabelAr} dir="rtl" value={option.labelAr} onChange={(event) => setOption(index, { labelAr: event.target.value })} />
                  <Input aria-label={copy.optionLabelFr} placeholder={copy.optionLabelFr} dir="ltr" value={option.labelFr} onChange={(event) => setOption(index, { labelFr: event.target.value })} />
                  <Input aria-label={copy.optionLabelEn} placeholder={copy.optionLabelEn} dir="ltr" value={option.labelEn} onChange={(event) => setOption(index, { labelEn: event.target.value })} />
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={copy.removeOption} onClick={() => set({ options: form.options.filter((_, position) => position !== index) })}>
                    <XIcon />
                  </Button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => set({ options: [...form.options, { ...BLANK_OPTION }] })}>
                <PlusIcon data-icon="inline-start" />
                {copy.addOption}
              </Button>
            </fieldset>
          ) : null}
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{copy.cancel}</Button>
          <Button disabled={save.isPending || !form.code.trim() || !form.labelAr.trim()} onClick={() => save.mutate()}>{copy.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
