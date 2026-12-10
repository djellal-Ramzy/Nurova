'use client';

import { PROMISE_ICONS } from '@nuvora/validation';
import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n-provider';
import { ChoiceGroup } from './choice-group';
import { LocalizedField } from './localized-field';
import { PROMISE_ICON_COMPONENTS } from '../../promise-icons';
import { RepeatableItems } from './repeatable-items';
import { ITEM_LIMITS, emptyItem, errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** Short commitments, each with an icon picked from a fixed set. */
export const PromisesForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'promises'>): ReactNode => {
  const content = useI18n().t.admin.content;
  const copy = content.fields;
  const set = fieldSetter(value, onChange);
  return (
    <>
      <LocalizedField label={copy.title} value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <RepeatableItems
        items={value.items}
        onChange={set('items')}
        errors={errorsUnder(errors, 'items')}
        limits={ITEM_LIMITS.promises}
        make={emptyItem.promises}
        readOnly={readOnly}
        renderItem={(item, update, itemErrors) => {
          const setItem = fieldSetter(item, update);
          return (
            <>
              <ChoiceGroup
                legend={copy.icon}
                options={PROMISE_ICONS}
                value={item.icon}
                onChange={setItem('icon')}
                label={(icon) => content.forms.icons[icon]}
                readOnly={readOnly}
                className="grid-cols-4 sm:grid-cols-8"
                render={(icon) => {
                  const Icon = PROMISE_ICON_COMPONENTS[icon];
                  return <Icon aria-hidden className="mx-auto size-5" />;
                }}
              />
              <LocalizedField label={copy.title} value={item.title} onChange={setItem('title')} errors={errorsUnder(itemErrors, 'title')} readOnly={readOnly} />
              <LocalizedField label={copy.body} multiline value={item.body} onChange={setItem('body')} errors={errorsUnder(itemErrors, 'body')} readOnly={readOnly} />
            </>
          );
        }}
      />
    </>
  );
};
