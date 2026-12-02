'use client';

import type { CategoryAttributeView } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/i18n-provider';
import { EMPTY_ATTRIBUTE, type AttributeDraft } from '../../editor/draft';
import { FilterSelect } from '../filter-select';

type AttributesCardProps = {
  /** What the product's categories offer (their ancestors' included), without duplicates. */
  offered: readonly CategoryAttributeView[];
  value: Record<string, AttributeDraft>;
  onChange: (attributeId: string, value: AttributeDraft) => void;
};

/** Specifications: one field per attribute, shaped by its kind. */
export const AttributesCard = ({ offered, value, onChange }: AttributesCardProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor.attributes;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {offered.length === 0 ? <p className="text-sm text-muted-foreground">{copy.none}</p> : null}
        <FieldGroup>
          {offered.map(({ attribute, isRequired }) => {
            const current = value[attribute.id] ?? EMPTY_ATTRIBUTE;
            const set = (patch: Partial<AttributeDraft>): void => onChange(attribute.id, { ...current, ...patch });
            const id = `attribute-${attribute.id}`;
            const label = (
              <span className="flex items-center gap-2">
                <span dir="auto">{attribute.labelAr}</span>
                {attribute.unit ? <span className="text-muted-foreground">({attribute.unit})</span> : null}
                {isRequired ? <Badge variant="outline">{copy.requiredHint}</Badge> : null}
              </span>
            );
            if (attribute.kind === 'text') {
              return (
                <Field key={attribute.id}>
                  <FieldLabel htmlFor={id}>{label}</FieldLabel>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input id={id} dir="rtl" placeholder={copy.textAr} value={current.textAr} onChange={(event) => set({ textAr: event.target.value })} />
                    <Input dir="ltr" placeholder={copy.textFr} aria-label={`${attribute.labelAr} — ${copy.textFr}`} value={current.textFr} onChange={(event) => set({ textFr: event.target.value })} />
                    <Input dir="ltr" placeholder={copy.textEn} aria-label={`${attribute.labelAr} — ${copy.textEn}`} value={current.textEn} onChange={(event) => set({ textEn: event.target.value })} />
                  </div>
                </Field>
              );
            }
            if (attribute.kind === 'number') {
              return (
                <Field key={attribute.id}>
                  <FieldLabel htmlFor={id}>{label}</FieldLabel>
                  <Input id={id} dir="ltr" inputMode="decimal" className="w-40" value={current.number} onChange={(event) => set({ number: event.target.value })} />
                </Field>
              );
            }
            if (attribute.kind === 'boolean') {
              return (
                <Field key={attribute.id}>
                  <FilterSelect
                    id={id}
                    label={attribute.labelAr}
                    anyLabel={copy.notSet}
                    value={current.boolean}
                    options={[
                      { value: 'true', label: copy.yes },
                      { value: 'false', label: copy.no },
                    ]}
                    onChange={(next) => set({ boolean: next })}
                  />
                </Field>
              );
            }
            if (attribute.kind === 'select') {
              return (
                <Field key={attribute.id}>
                  <FilterSelect
                    id={id}
                    label={attribute.labelAr}
                    anyLabel={copy.notSet}
                    value={current.optionIds[0] ?? ''}
                    options={attribute.options.map((option) => ({ value: option.id, label: option.labelAr }))}
                    onChange={(next) => set({ optionIds: next ? [next] : [] })}
                  />
                </Field>
              );
            }
            return (
              <Field key={attribute.id}>
                <FieldLabel>{label}</FieldLabel>
                <div className="flex flex-wrap gap-3">
                  {attribute.options.map((option) => (
                    <label key={option.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={current.optionIds.includes(option.id)}
                        onCheckedChange={(on) =>
                          set({ optionIds: on ? [...current.optionIds, option.id] : current.optionIds.filter((optionId) => optionId !== option.id) })
                        }
                      />
                      <span dir="auto">{option.labelAr}</span>
                    </label>
                  ))}
                </div>
              </Field>
            );
          })}
        </FieldGroup>
      </CardContent>
    </Card>
  );
};
