'use client';

import { NEW_ARRIVALS_COUNT, PRODUCT_RAIL_SOURCES, type ProductRailSource } from '@nuvora/validation';
import { useId, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/i18n/i18n-provider';
import { useCategoryOptions } from '../../query';
import { LocalizedField } from './localized-field';
import { ProductPicker } from './product-picker';
import { RailPreviewCount } from './rail-preview-count';
import { errorsUnder, fieldSetter, withRailSource, type SectionFormProps } from './section-draft';

/** Non-breaking spaces per level, so children read under their parent. */
const INDENT = '   ';

type SourceFieldProps = { value: ProductRailSource; onChange: (next: ProductRailSource) => void; readOnly?: boolean };

const SourceField = ({ value, onChange, readOnly = false }: SourceFieldProps): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const id = useId();
  const items = PRODUCT_RAIL_SOURCES.map((source) => ({ value: source, label: copy.railSources[source] }));
  return (
    <Field className="gap-1">
      <FieldLabel htmlFor={id}>{copy.railSource}</FieldLabel>
      <Select items={items} value={value} disabled={readOnly} onValueChange={(next) => next && onChange(next as ProductRailSource)}>
        <SelectTrigger id={id} className="h-11 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} className="min-h-11">
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
};

type CategoryFieldProps = { value: string; onChange: (next: string) => void; error?: string; readOnly?: boolean };

/** The category a category row shows; hidden categories cannot be chosen (they have no shop page). */
const CategoryField = ({ value, onChange, error, readOnly = false }: CategoryFieldProps): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.admin.content.fields;
  const id = useId();
  const { data: options = [] } = useCategoryOptions();
  const items = options.map((option) => ({
    value: option.id,
    label: `${INDENT.repeat(option.depth)}${option.name[locale] ?? option.name.ar}${option.isActive ? '' : ` (${copy.categoryHidden})`}`,
    disabled: !option.isActive,
  }));
  return (
    <Field data-invalid={error ? true : undefined} className="gap-1">
      <FieldLabel htmlFor={id}>{copy.category}</FieldLabel>
      <Select items={items} value={value || null} disabled={readOnly} onValueChange={(next) => onChange(next ? String(next) : '')}>
        <SelectTrigger id={id} className="h-11 w-full" aria-invalid={error ? true : undefined}>
          <SelectValue placeholder={copy.categoryChoose} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value} disabled={item.disabled} className="min-h-11">
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <FieldDescription>{copy.railCategoryHelp}</FieldDescription>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
};

/**
 * A row of products: best sellers, on sale, one category or a hand-picked list.
 * Switching the source clears the category and the picked products of the old one.
 */
export const ProductRailForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'product_rail'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  const countId = useId();
  const seeAllId = useId();
  return (
    <>
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <SourceField value={value.source} onChange={(source) => onChange(withRailSource(value, source))} readOnly={readOnly} />
      {value.source === 'category' ? <CategoryField value={value.categoryId} onChange={set('categoryId')} error={errors.categoryId} readOnly={readOnly} /> : null}
      {value.source === 'picked' ? <ProductPicker value={value.productIds} onChange={set('productIds')} error={errors.productIds} readOnly={readOnly} /> : null}
      {value.source === 'picked' ? null : (
        <Field data-invalid={errors.count ? true : undefined} className="max-w-40 gap-1">
          <FieldLabel htmlFor={countId}>{copy.count}</FieldLabel>
          <Input
            id={countId}
            type="number"
            inputMode="numeric"
            min={NEW_ARRIVALS_COUNT.min}
            max={NEW_ARRIVALS_COUNT.max}
            value={Number.isNaN(value.count) ? '' : value.count}
            readOnly={readOnly}
            aria-invalid={errors.count ? true : undefined}
            onChange={(event) => set('count')(event.target.valueAsNumber)}
          />
          {errors.count ? <FieldError>{errors.count}</FieldError> : null}
        </Field>
      )}
      <Field orientation="horizontal" className="min-h-11 items-start gap-3">
        <Checkbox id={seeAllId} checked={value.seeAll} disabled={readOnly} onCheckedChange={(checked) => set('seeAll')(checked === true)} />
        <span className="flex flex-col gap-1">
          <FieldLabel htmlFor={seeAllId}>{copy.seeAll}</FieldLabel>
          <FieldDescription>{copy.seeAllHelp}</FieldDescription>
        </span>
      </Field>
      <RailPreviewCount draft={value} />
    </>
  );
};
