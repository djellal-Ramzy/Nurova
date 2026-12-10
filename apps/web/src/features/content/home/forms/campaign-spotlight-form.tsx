'use client';

import type { ContentCampaignOption } from '@nuvora/contracts';
import { NEW_ARRIVALS_COUNT } from '@nuvora/validation';
import { useId, type ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { STATUS_TONE } from '@/features/discounts/discount-form';
import { formatDate, fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { useCampaignOptions } from '../../query';
import { LocalizedField } from './localized-field';
import { errorsUnder, fieldSetter, type SectionFormProps } from './section-draft';

/** Campaigns the storefront will not show: still pickable (to prepare ahead or fix later), but marked. */
const NOT_RUNNING: ReadonlySet<ContentCampaignOption['status']> = new Set(['ended', 'stopped']);

const periodText = (option: ContentCampaignOption, locale: Parameters<typeof formatDate>[0], copy: { campaignFrom: string; campaignUntil: string }): string =>
  option.startsAt
    ? fill(copy.campaignFrom, { from: formatDate(locale, option.startsAt), to: formatDate(locale, option.endsAt) })
    : fill(copy.campaignUntil, { to: formatDate(locale, option.endsAt) });

type CampaignFieldProps = { value: string; onChange: (next: string) => void; error?: string; readOnly?: boolean };

/** The campaign a spotlight shows: name, status badge and dates on every option. */
const CampaignField = ({ value, onChange, error, readOnly = false }: CampaignFieldProps): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.admin.content.fields;
  const statuses = t.admin.discounts.statuses;
  const id = useId();
  const { data: options = [] } = useCampaignOptions();
  const items = options.map((option) => ({ value: option.id, label: option.name }));
  const selected = options.find((option) => option.id === value);
  const notRunning = selected !== undefined && NOT_RUNNING.has(selected.status);

  return (
    <Field data-invalid={error ? true : undefined} className="gap-1">
      <FieldLabel htmlFor={id}>{copy.campaign}</FieldLabel>
      <Select items={items} value={value || null} disabled={readOnly} onValueChange={(next) => onChange(next ? String(next) : '')}>
        <SelectTrigger id={id} className="h-11 w-full" aria-invalid={error ? true : undefined} aria-describedby={notRunning ? `${id}-help ${id}-status` : `${id}-help`}>
          <SelectValue placeholder={copy.campaignChoose} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id} className="min-h-11">
                <span className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span>{option.name}</span>
                    <StatusBadge tone={STATUS_TONE[option.status]}>{statuses[option.status]}</StatusBadge>
                  </span>
                  <span className="text-xs text-muted-foreground">{periodText(option, locale, copy)}</span>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {selected && notRunning ? (
        <p id={`${id}-status`} className="text-xs text-destructive">
          {`${statuses[selected.status]}: ${copy.campaignNotRunning}`}
        </p>
      ) : null}
      <FieldDescription id={`${id}-help`}>{copy.campaignHelp}</FieldDescription>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
};

/** A running campaign, with its products: which campaign, an optional heading and how many products. */
export const CampaignSpotlightForm = ({ value, onChange, errors, readOnly }: SectionFormProps<'campaign_spotlight'>): ReactNode => {
  const copy = useI18n().t.admin.content.fields;
  const set = fieldSetter(value, onChange);
  const countId = useId();
  return (
    <>
      <CampaignField value={value.campaignId} onChange={set('campaignId')} error={errors.campaignId} readOnly={readOnly} />
      <LocalizedField label={copy.title} optional value={value.title} onChange={set('title')} errors={errorsUnder(errors, 'title')} readOnly={readOnly} />
      <p className="-mt-2 text-xs text-muted-foreground">{copy.spotlightTitleHelp}</p>
      <Field data-invalid={errors.count ? true : undefined} className="max-w-40 gap-1">
        <FieldLabel htmlFor={countId}>{copy.count}</FieldLabel>
        <Input
          id={countId}
          type="number"
          inputMode="numeric"
          min={NEW_ARRIVALS_COUNT.min}
          max={NEW_ARRIVALS_COUNT.max}
          value={Number.isNaN(value.count) ? '' : value.count}
          readOnly={readOnly}
          aria-invalid={errors.count ? true : undefined}
          onChange={(event) => set('count')(event.target.valueAsNumber)}
        />
        {errors.count ? <FieldError>{errors.count}</FieldError> : null}
      </Field>
    </>
  );
};
