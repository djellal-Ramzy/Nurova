'use client';

import type { ReactNode } from 'react';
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
};

/** A labelled select for list filters and sorting. */
export const FilterSelect = <T extends string>({ id, label, value, options, anyLabel, onChange }: FilterSelectProps<T>): ReactNode => {
  const items = [...(anyLabel ? [{ value: ANY, label: anyLabel }] : []), ...options];
  const toValue = (next: string): T | '' => options.find((option) => option.value === next)?.value ?? '';
  return (
    <label htmlFor={id} className="flex min-w-40 flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Select items={items} value={value || ANY} onValueChange={(next) => onChange(toValue(String(next ?? ANY)))}>
        <SelectTrigger id={id} className="h-9 w-full text-sm text-foreground">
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
