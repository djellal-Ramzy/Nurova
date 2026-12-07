'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n-provider';
import { HrefField } from './href-field';
import { ImageField } from './image-field';
import { LocalizedField } from './localized-field';
import { RepeatableItems } from './repeatable-items';
import { ITEM_LIMITS, emptyItem, errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** Up to four tiles, each a label, an optional note and image, and a link. */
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
          return (
            <>
              <LocalizedField label={copy.label} value={item.label} onChange={setItem('label')} errors={errorsUnder(itemErrors, 'label')} readOnly={readOnly} />
              <LocalizedField label={copy.note} optional value={item.note} onChange={setItem('note')} errors={errorsUnder(itemErrors, 'note')} readOnly={readOnly} />
              <HrefField value={item.href} onChange={setItem('href')} error={itemErrors.href} readOnly={readOnly} />
              <ImageField label={copy.image} optional value={item.image} onChange={setItem('image')} errors={errorsUnder(itemErrors, 'image')} readOnly={readOnly} />
            </>
          );
        }}
      />
    </>
  );
};
