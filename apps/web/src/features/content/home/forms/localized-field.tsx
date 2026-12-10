'use client';

import { CONTENT_LOCALES, type ContentLocale } from '@nuvora/validation';
import { useId, type ReactNode } from 'react';
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/i18n/i18n-provider';
import type { FieldErrors, LocalizedDraft } from './section-draft';

const DIRECTION: Readonly<Record<ContentLocale, 'rtl' | 'ltr'>> = { ar: 'rtl', fr: 'ltr', en: 'ltr' };

type LocalizedFieldProps = {
  label: string;
  value: LocalizedDraft;
  onChange: (next: LocalizedDraft) => void;
  /** Errors under this field: keys `ar`, `fr`, `en`, or `''` for the field as a whole. */
  errors: FieldErrors;
  multiline?: boolean;
  optional?: boolean;
  readOnly?: boolean;
};

/**
 * One text in Arabic, French and English. Arabic comes first and is marked
 * required (unless the whole text is optional); each input is written in its
 * own direction whatever the interface language.
 */
export const LocalizedField = ({ label, value, onChange, errors, multiline = false, optional = false, readOnly = false }: LocalizedFieldProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content;
  const id = useId();
  const Control = multiline ? Textarea : Input;

  return (
    <FieldSet className="gap-2">
      <FieldLegend variant="label" className="mb-0 flex items-baseline gap-2">
        {label}
        {optional ? <span className="text-xs font-normal text-muted-foreground">{copy.fields.optional}</span> : null}
      </FieldLegend>
      {errors[''] ? <FieldError>{errors['']}</FieldError> : null}
      <div className="flex flex-col gap-2 rounded-lg bg-surface-sunken/60 p-2">
        {CONTENT_LOCALES.map((locale) => {
          const inputId = `${id}-${locale}`;
          const error = errors[locale];
          const required = locale === 'ar' && !optional;
          return (
            <Field key={locale} data-invalid={error ? true : undefined} className="gap-1">
              <FieldLabel htmlFor={inputId} className="text-xs font-medium text-muted-foreground">
                <span className="sr-only">{`${label} – `}</span>
                {copy.languages[locale]}
                {required ? <span aria-hidden className="text-destructive">*</span> : null}
              </FieldLabel>
              <Control
                id={inputId}
                dir={DIRECTION[locale]}
                lang={locale}
                value={value[locale]}
                readOnly={readOnly}
                required={required}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${inputId}-error` : undefined}
                onChange={(event) => onChange({ ...value, [locale]: event.target.value })}
                className="bg-background"
              />
              {error ? <FieldError id={`${inputId}-error`}>{error}</FieldError> : null}
            </Field>
          );
        })}
      </div>
    </FieldSet>
  );
};
