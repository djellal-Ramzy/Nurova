'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n/i18n-provider';
import { queryOf, type PeriodSelection } from './period';

type PresetKind = Exclude<PeriodSelection['kind'], 'custom'>;
const PRESETS: readonly PresetKind[] = ['today', '7d', '30d', 'month'];

type PeriodPickerProps = {
  value: PeriodSelection;
  onChange: (selection: PeriodSelection) => void;
  /** The store's today (YYYY-MM-DD): fills the custom range and caps it. */
  today: string;
  /** On the dark cash band, or on a light page. */
  tone?: 'dark' | 'light';
};

const TONES = {
  dark: { idle: 'border-white/15 text-white/75 hover:bg-white/10 hover:text-white', active: 'border-transparent bg-white text-brand-spruce', input: 'border-white/20 bg-white/10 text-white [color-scheme:dark]' },
  light: { idle: 'border-border text-muted-foreground hover:bg-muted hover:text-foreground', active: 'border-transparent bg-primary text-primary-foreground', input: 'border-border bg-background text-foreground' },
} as const;

/** Presets in one row (a radio group); "Custom" opens two dates and Apply. */
export const PeriodPicker = ({ value, onChange, today, tone = 'light' }: PeriodPickerProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.dashboard.period;
  const colors = TONES[tone];
  const current = queryOf(value, today);
  const [custom, setCustom] = useState(value.kind === 'custom');
  const [from, setFrom] = useState(current.from ?? today);
  const [to, setTo] = useState(current.to ?? today);
  const labels: Readonly<Record<PeriodSelection['kind'], string>> = { today: copy.today, '7d': copy.last7, '30d': copy.last30, month: copy.month, custom: copy.custom };

  const chip = (kind: PeriodSelection['kind'], selected: boolean, onSelect: () => void) => (
    <button
      key={kind}
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn('h-8 rounded-md border px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', selected ? colors.active : colors.idle)}
    >
      {labels[kind]}
    </button>
  );

  const apply = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (from && to && from <= to) onChange({ kind: 'custom', from, to: to > today ? today : to });
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <div role="radiogroup" aria-label={copy.label} className="flex flex-wrap gap-1.5">
        {PRESETS.map((kind) =>
          chip(kind, !custom && value.kind === kind, () => {
            setCustom(false);
            onChange({ kind });
          }),
        )}
        {chip('custom', custom, () => setCustom(true))}
      </div>
      {custom ? (
        <form onSubmit={apply} className="flex flex-wrap items-end gap-2 text-xs">
          <label className="flex flex-col gap-1">
            <span className={tone === 'dark' ? 'text-white/70' : 'text-muted-foreground'}>{copy.from}</span>
            <input type="date" required value={from} max={to || today} onChange={(event) => setFrom(event.target.value)} className={cn('h-8 rounded-md border px-2 tabular-nums', colors.input)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={tone === 'dark' ? 'text-white/70' : 'text-muted-foreground'}>{copy.to}</span>
            <input type="date" required value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} className={cn('h-8 rounded-md border px-2 tabular-nums', colors.input)} />
          </label>
          <button type="submit" className={cn('h-8 rounded-md border px-3 font-medium', colors.active)}>
            {copy.apply}
          </button>
        </form>
      ) : null}
    </div>
  );
};
