'use client';

import { BANNER_LAYOUTS, BANNER_TONES } from '@nuvora/validation';
import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { ChoiceGroup } from './choice-group';
import { CtaFields } from './href-field';
import { ImageField } from './image-field';
import { LocalizedField } from './localized-field';
import { errorsUnder, fieldSetter, type BannerLayout, type BannerTone, type SectionFormProps } from './section-draft';

/** The ground each tone paints behind the banner text (brand colours, fixed across themes); the swatch ring keeps dark tones visible on dark cards. */
const TONE_SWATCH: Readonly<Record<BannerTone, string>> = {
  spruce: 'bg-brand-spruce',
  aurora: 'bg-brand-aurora',
  dawn: 'bg-brand-dawn',
  bone: 'bg-brand-bone',
};

/** A miniature of each layout: text block and image side by side, or text over the image. */
const LayoutSketch = ({ layout }: { layout: BannerLayout }): ReactNode =>
  layout === 'split' ? (
    <span aria-hidden className="grid h-10 w-16 shrink-0 grid-cols-2 overflow-hidden rounded-sm">
      <span className="flex flex-col justify-center gap-1 bg-muted-foreground/15 p-1">
        <span className="h-1 w-3/4 rounded-full bg-muted-foreground/50" />
        <span className="h-1 w-1/2 rounded-full bg-muted-foreground/35" />
      </span>
      <span className="bg-linear-to-br from-primary/40 to-dawn/50" />
    </span>
  ) : (
    <span aria-hidden className="flex h-10 w-16 shrink-0 flex-col justify-end gap-1 rounded-sm bg-linear-to-br from-primary/40 to-dawn/50 p-1.5">
      <span className="h-1 w-3/4 rounded-full bg-white/80" />
      <span className="h-1 w-1/2 rounded-full bg-white/60" />
    </span>
  );

/** An image with a headline, optional text and button, in a brand tone and one of two layouts. */
export const BannerForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'banner'>): ReactNode => {
  const content = useI18n().t.admin.content;
  const copy = content.fields;
  const set = fieldSetter(value, onChange);
  return (
    <>
      <ImageField label={copy.image} value={value.image} onChange={set('image')} errors={errorsUnder(errors, 'image')} readOnly={readOnly} />
      <ImageField label={copy.mobileImage} optional value={value.mobileImage} onChange={set('mobileImage')} errors={errorsUnder(errors, 'mobileImage')} readOnly={readOnly} />
      <ChoiceGroup
        legend={copy.tone}
        options={BANNER_TONES}
        value={value.tone}
        onChange={set('tone')}
        label={(tone) => copy.tones[tone]}
        readOnly={readOnly}
        className="grid-cols-2 sm:grid-cols-4"
        render={(tone) => (
          <>
            <span aria-hidden className={cn('size-6 shrink-0 rounded-full ring-2 ring-foreground/45', TONE_SWATCH[tone])} />
            <span aria-hidden>{copy.tones[tone]}</span>
          </>
        )}
      />
      <ChoiceGroup
        legend={copy.layout}
        options={BANNER_LAYOUTS}
        value={value.layout}
        onChange={set('layout')}
        label={(layout) => copy.layouts[layout]}
        readOnly={readOnly}
        className="sm:grid-cols-2"
        render={(layout) => (
          <>
            <LayoutSketch layout={layout} />
            <span aria-hidden>{copy.layouts[layout]}</span>
          </>
        )}
      />
      <LocalizedField label={copy.eyebrow} optional value={value.eyebrow} onChange={set('eyebrow')} errors={errorsUnder(errors, 'eyebrow')} readOnly={readOnly} />
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <LocalizedField label={copy.body} optional multiline value={value.body} onChange={set('body')} errors={errorsUnder(errors, 'body')} readOnly={readOnly} />
      <CtaFields legend={copy.cta} optional value={value.cta} onChange={set('cta')} errors={errorsUnder(errors, 'cta')} readOnly={readOnly} />
    </>
  );
};
