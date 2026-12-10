'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n-provider';
import { CtaFields } from './href-field';
import { ImageField } from './image-field';
import { LocalizedField } from './localized-field';
import { errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** The opening band: headline, lead, two buttons and an optional image. */
export const HeroForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'hero'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  return (
    <>
      <LocalizedField label={copy.eyebrow} optional value={value.eyebrow} onChange={set('eyebrow')} errors={errorsUnder(errors, 'eyebrow')} readOnly={readOnly} />
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <LocalizedField label={copy.lead} multiline value={value.lead} onChange={set('lead')} errors={errorsUnder(errors, 'lead')} readOnly={readOnly} />
      <CtaFields legend={copy.primaryCta} value={value.primaryCta} onChange={set('primaryCta')} errors={errorsUnder(errors, 'primaryCta')} readOnly={readOnly} />
      <CtaFields legend={copy.secondaryCta} optional value={value.secondaryCta} onChange={set('secondaryCta')} errors={errorsUnder(errors, 'secondaryCta')} readOnly={readOnly} />
      <ImageField label={copy.image} optional value={value.image} onChange={set('image')} errors={errorsUnder(errors, 'image')} readOnly={readOnly} />
    </>
  );
};
