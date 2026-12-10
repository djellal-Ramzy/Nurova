'use client';

import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FieldError, FieldLegend, FieldSet } from '@/components/ui/field';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorsUnder, type FieldErrors } from './section-draft';

type RepeatableItemsProps<T> = {
  items: readonly T[];
  onChange: (next: T[]) => void;
  /** Errors under the list: `''` for the list itself, `0.title.ar` for an item's field. */
  errors: FieldErrors;
  limits: { readonly min: number; readonly max: number };
  make: () => T;
  readOnly?: boolean;
  /** The fields of one item; `itemErrors` are relative to the item. */
  renderItem: (item: T, update: (next: T) => void, itemErrors: FieldErrors) => ReactNode;
};

const moveItem = <T,>(items: readonly T[], from: number, to: number): T[] => {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
};

/** A list of items with add, remove and reorder, kept within the kind's limits. */
export const RepeatableItems = <T,>({ items, onChange, errors, limits, make, readOnly = false, renderItem }: RepeatableItemsProps<T>): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content;
  const canAdd = !readOnly && items.length < limits.max;
  const canRemove = !readOnly && items.length > limits.min;

  return (
    <FieldSet className="gap-3">
      <FieldLegend>{copy.fields.items}</FieldLegend>
      {errors[''] ? <FieldError>{errors['']}</FieldError> : null}
      <ol className="flex flex-col gap-3">
        {items.map((item, index) => {
          const label = fill(copy.forms.item, { n: index + 1 });
          return (
            // Items have no id of their own; the position is their identity while editing.
            <li key={index} className="flex flex-col gap-3 rounded-lg border bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{label}</span>
                {readOnly ? null : (
                  <span className="flex gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`${copy.forms.moveItemUp}: ${label}`}
                      disabled={index === 0}
                      onClick={() => onChange(moveItem(items, index, index - 1))}
                    >
                      <ArrowUpIcon aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`${copy.forms.moveItemDown}: ${label}`}
                      disabled={index === items.length - 1}
                      onClick={() => onChange(moveItem(items, index, index + 1))}
                    >
                      <ArrowDownIcon aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`${copy.fields.removeItem}: ${label}`}
                      disabled={!canRemove}
                      onClick={() => onChange(items.filter((_, position) => position !== index))}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2Icon aria-hidden />
                    </Button>
                  </span>
                )}
              </div>
              {renderItem(
                item,
                (next) => onChange(items.map((current, position) => (position === index ? next : current))),
                errorsUnder(errors, String(index)),
              )}
            </li>
          );
        })}
      </ol>
      {canAdd ? (
        <Button type="button" variant="outline" className="self-start" onClick={() => onChange([...items, make()])}>
          <PlusIcon data-icon="inline-start" aria-hidden />
          {copy.fields.addItem}
        </Button>
      ) : null}
    </FieldSet>
  );
};
