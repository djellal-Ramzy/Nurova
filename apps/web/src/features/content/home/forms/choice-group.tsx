'use client';

import { useId, type ReactNode } from 'react';
import { FieldLegend, FieldSet } from '@/components/ui/field';
import { cn } from '@/lib/utils';

type ChoiceGroupProps<T extends string> = {
  legend: string;
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  /** The visible content of one option (its accessible name comes from `label`). */
  render: (option: T) => ReactNode;
  label: (option: T) => string;
  readOnly?: boolean;
  className?: string;
};

/** A row of large radio cards (icons, colours, layouts); arrow keys move between them like any radio group. */
export const ChoiceGroup = <T extends string>({ legend, options, value, onChange, render, label, readOnly = false, className }: ChoiceGroupProps<T>): ReactNode => {
  const name = useId();
  return (
    <FieldSet className="gap-2">
      <FieldLegend variant="label" className="mb-0">
        {legend}
      </FieldLegend>
      <div className={cn('grid gap-2', className)}>
        {options.map((option) => (
          <label
            key={option}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border bg-card p-2 text-sm transition-colors has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-60"
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              disabled={readOnly && value !== option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {render(option)}
            <span className="sr-only">{label(option)}</span>
          </label>
        ))}
      </div>
    </FieldSet>
  );
};
