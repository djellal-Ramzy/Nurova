'use client';

import { NEW_ARRIVALS_COUNT } from '@nuvora/validation';
import { useId, type ReactNode } from 'react';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/i18n-provider';
import { LocalizedField } from './localized-field';
import { errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** The latest products: a heading and how many to show. */
export const NewArrivalsForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'new_arrivals'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  const id = useId();
  return (
    <>
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <Field data-invalid={errors.count ? true : undefined} className="max-w-40 gap-1">
        <FieldLabel htmlFor={id}>{copy.count}</FieldLabel>
        <Input
          id={id}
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
    </>
  );
};
