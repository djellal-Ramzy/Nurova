'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n-provider';
import { LocalizedField } from './localized-field';
import { errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** The categories are listed automatically; only the heading is edited. */
export const CategoriesForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'categories'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  return <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />;
};
