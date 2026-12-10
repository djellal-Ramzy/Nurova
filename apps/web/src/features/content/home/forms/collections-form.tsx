'use client';

import type { ContentCategoryOption } from '@nuvora/contracts';
import { useId, type ReactNode } from 'react';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/i18n/i18n-provider';
import { useCategoryOptions } from '../../query';
import { HrefField } from './href-field';
import { ImageField } from './image-field';
import { LocalizedField } from './localized-field';
import { RepeatableItems } from './repeatable-items';
import { ITEM_LIMITS, emptyItem, emptyText, errorsUnder, fieldSetter, type CollectionItemDraft, type SectionFormProps } from './section-draft';

/** Stands for "no category" (a Select item cannot have an empty value). */
const NONE = '__none__';
/** Non-breaking spaces per level, so children read under their parent. */
const INDENT = '   ';

type CategoryOptionsCopy = { categoryNone: string; categoryHidden: string };

const optionLabel = (option: ContentCategoryOption, locale: 'ar' | 'fr' | 'en', copy: CategoryOptionsCopy): string => {
  const name = option.name[locale] ?? option.name.ar;
  const hidden = option.isActive ? '' : ` (${copy.categoryHidden})`;
  return `${INDENT.repeat(option.depth)}${name}${hidden}`;
};

type CategoryFieldProps = {
  value: string;
  onChange: (next: string) => void;
  readOnly?: boolean;
};

/** Which catalogue category a tile shows, or none for a link of one's own. */
const CategoryField = ({ value, onChange, readOnly = false }: CategoryFieldProps): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.admin.content.fields;
  const id = useId();
  const { data: options = [] } = useCategoryOptions();
  const items = [{ value: NONE, label: copy.categoryNone }, ...options.map((option) => ({ value: option.id, label: optionLabel(option, locale, copy) }))];

  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>{copy.category}</FieldLabel>
      <Select items={items} value={value || NONE} disabled={readOnly} onValueChange={(next) => onChange(next && next !== NONE ? String(next) : '')}>
        <SelectTrigger id={id} className="w-full" aria-describedby={`${id}-help`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <FieldDescription id={`${id}-help`}>{copy.categoryHelp}</FieldDescription>
    </Field>
  );
};

/**
 * A category tile drops its own link: the category's page is where it leads.
 * A link tile turning into a category tile also drops its name, which named
 * the link, so the category's own name shows unless one is typed again.
 */
const withCategory = (item: CollectionItemDraft, category: string): CollectionItemDraft => {
  if (!category) return { ...item, category };
  return { ...item, category, href: '', label: item.category ? item.label : emptyText() };
};

/**
 * Up to four tiles. A tile either shows a catalogue category (its name,
 * picture and page, with an optional name of its own) or is a plain link
 * with its own name.
 */
export const CollectionsForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'collections'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  return (
    <>
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <RepeatableItems
        items={value.items}
        onChange={set('items')}
        errors={errorsUnder(errors, 'items')}
        limits={ITEM_LIMITS.collections}
        make={emptyItem.collections}
        readOnly={readOnly}
        renderItem={(item, update, itemErrors) => {
          const setItem = fieldSetter(item, update);
          const fromCategory = item.category !== '';
          return (
            <>
              <CategoryField value={item.category} onChange={(category) => update(withCategory(item, category))} readOnly={readOnly} />
              <LocalizedField
                label={fromCategory ? copy.tileName : copy.label}
                optional={fromCategory}
                value={item.label}
                onChange={setItem('label')}
                errors={errorsUnder(itemErrors, 'label')}
                readOnly={readOnly}
              />
              {fromCategory ? <p className="-mt-2 text-xs text-muted-foreground">{copy.tileNameHelp}</p> : null}
              <LocalizedField label={copy.note} optional value={item.note} onChange={setItem('note')} errors={errorsUnder(itemErrors, 'note')} readOnly={readOnly} />
              {fromCategory ? null : <HrefField value={item.href} onChange={setItem('href')} error={itemErrors.href} readOnly={readOnly} />}
              <ImageField label={copy.image} optional value={item.image} onChange={setItem('image')} errors={errorsUnder(itemErrors, 'image')} readOnly={readOnly} />
            </>
          );
        }}
      />
    </>
  );
};
