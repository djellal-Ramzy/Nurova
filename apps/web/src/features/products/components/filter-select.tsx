'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** The value that stands for "no filter" (a Select item cannot have an empty value). */
const ANY = '__any__';

type FilterSelectProps<T extends string> = {
  id: string;
  label: string;
  value: T | '';
  options: readonly { value: T; label: string }[];
  /** Label of the "no filter" choice; omit it when a value is always chosen. */
  anyLabel?: string;
  onChange: (value: T | '') => void;
  /** Extra trigger classes, merged over the default height (e.g. min-h-11 for a 44 px storefront target). */
  triggerClassName?: string;
};

/** A labelled select for list filters and sorting. */
export const FilterSelect = <T extends string>({ id, label, value, options, anyLabel, onChange, triggerClassName }: FilterSelectProps<T>): ReactNode => {
  const items = [...(anyLabel ? [{ value: ANY, label: anyLabel }] : []), ...options];
  const toValue = (next: string): T | '' => options.find((option) => option.value === next)?.value ?? '';
  return (
    <label htmlFor={id} className="flex min-w-40 flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Select items={items} value={value || ANY} onValueChange={(next) => onChange(toValue(String(next ?? ANY)))}>
        <SelectTrigger id={id} className={cn('h-9 w-full text-sm text-foreground', triggerClassName)}>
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
    </label>
  );
};
