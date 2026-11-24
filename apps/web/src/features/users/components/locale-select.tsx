'use client';

import type { ReactNode } from 'react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/i18n/i18n-provider';
import { USER_LOCALES, type UserLocale } from '../api';

type LocaleSelectProps = { id: string; value: UserLocale; onChange: (locale: UserLocale) => void };

/** Back-office account language. The API accepts French and Arabic only. */
export const LocaleSelect = ({ id, value, onChange }: LocaleSelectProps): ReactNode => {
  const { t } = useI18n();
  const items = USER_LOCALES.map((code) => ({ value: code, label: t.admin.users.languages[code] }));
  return (
    <Select items={items} value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger id={id} className="h-10 w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
};
