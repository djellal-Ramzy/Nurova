'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n-provider';
import { CtaFields } from './href-field';
import { LocalizedField } from './localized-field';
import { errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** The dark invitation band near the bottom of the homepage. */
export const HelpCtaForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'help_cta'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  return (
    <>
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <LocalizedField label={copy.body} multiline value={value.body} onChange={set('body')} errors={errorsUnder(errors, 'body')} readOnly={readOnly} />
      <CtaFields legend={copy.primaryCta} value={value.primaryCta} onChange={set('primaryCta')} errors={errorsUnder(errors, 'primaryCta')} readOnly={readOnly} />
      <CtaFields legend={copy.secondaryCta} optional value={value.secondaryCta} onChange={set('secondaryCta')} errors={errorsUnder(errors, 'secondaryCta')} readOnly={readOnly} />
    </>
  );
};
