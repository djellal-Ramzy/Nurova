'use client';

import { useId, type ReactNode } from 'react';
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/i18n-provider';
import { LocalizedField } from './localized-field';
import { errorsUnder, type CtaDraft, type FieldErrors } from './section-draft';

type HrefFieldProps = {
  value: string;
  onChange: (next: string) => void;
  error?: string;
  readOnly?: boolean;
};

/** A link: a store path, an in-page anchor or an https address. Always left to right. */
export const HrefField = ({ value, onChange, error, readOnly = false }: HrefFieldProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content.fields;
  const id = useId();

  return (
    <Field data-invalid={error ? true : undefined} className="gap-1">
      <FieldLabel htmlFor={id}>{copy.href}</FieldLabel>
      <Input
        id={id}
        dir="ltr"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder="/shop"
        value={value}
        readOnly={readOnly}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldDescription id={`${id}-help`}>{copy.hrefHelp}</FieldDescription>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
};

type CtaFieldsProps = {
  legend: string;
  value: CtaDraft;
  onChange: (next: CtaDraft) => void;
  errors: FieldErrors;
  optional?: boolean;
  readOnly?: boolean;
};

/** A button: its text in three languages and where it leads. */
export const CtaFields = ({ legend, value, onChange, errors, optional = false, readOnly = false }: CtaFieldsProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content.fields;

  return (
    <FieldSet className="gap-3 rounded-lg border p-3">
      <FieldLegend className="flex items-baseline gap-2 px-1">
        {legend}
        {optional ? <span className="text-xs font-normal text-muted-foreground">{copy.optional}</span> : null}
      </FieldLegend>
      <LocalizedField
        label={copy.label}
        value={value.label}
        onChange={(label) => onChange({ ...value, label })}
        errors={errorsUnder(errors, 'label')}
        optional={optional}
        readOnly={readOnly}
      />
      <HrefField value={value.href} onChange={(href) => onChange({ ...value, href })} error={errors.href} readOnly={readOnly} />
    </FieldSet>
  );
};
