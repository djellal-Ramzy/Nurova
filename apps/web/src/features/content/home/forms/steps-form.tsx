'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n-provider';
import { LocalizedField } from './localized-field';
import { RepeatableItems } from './repeatable-items';
import { ITEM_LIMITS, emptyItem, errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** Numbered steps; the numbers follow the order of the items. */
export const StepsForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'steps'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  return (
    <>
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <RepeatableItems
        items={value.items}
        onChange={set('items')}
        errors={errorsUnder(errors, 'items')}
        limits={ITEM_LIMITS.steps}
        make={emptyItem.steps}
        readOnly={readOnly}
        renderItem={(item, update, itemErrors) => {
          const setItem = fieldSetter(item, update);
          return (
            <>
              <LocalizedField label={copy.title} value={item.title} onChange={setItem('title')} errors={errorsUnder(itemErrors, 'title')} readOnly={readOnly} />
              <LocalizedField label={copy.body} multiline value={item.body} onChange={setItem('body')} errors={errorsUnder(itemErrors, 'body')} readOnly={readOnly} />
            </>
          );
        }}
      />
    </>
  );
};
