'use client';

import type { DeliveryOption, DeliveryOptionsResponse } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { Controller, type Control, type UseFormSetValue } from 'react-hook-form';
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { fill, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { modesOf, optionFor, providersFor, type CheckoutValues } from '../model';

export const SELECT_CLASS =
  'h-10 w-full rounded-md border bg-background px-3 text-sm aria-invalid:border-destructive';
const CHOICE_CLASS =
  'flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5';

type DeliveryFieldsProps = {
  control: Control<CheckoutValues>;
  setValue: UseFormSetValue<CheckoutValues>;
  options: DeliveryOptionsResponse | null;
  values: Pick<CheckoutValues, 'deliveryMode' | 'connectionId'>;
};

/** Home or stop desk; the carrier only when the store lets the customer choose; the desk for stop-desk delivery. */
export const DeliveryFields = ({
  control,
  setValue,
  options,
  values,
}: DeliveryFieldsProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.checkout.delivery;
  const modes = modesOf(options);
  const providers = providersFor(options, values.deliveryMode);
  const chosen = optionFor(options, values);
  const feeOf = (option: DeliveryOption | null): string | null => {
    if (!option) return null;
    if (option.freeShipping) return copy.free;
    return formatPrice(locale, Number(option.fee));
  };

  if (modes.length === 0) return null;

  return (
    <FieldSet>
      <FieldLegend>{copy.title}</FieldLegend>
      {/* One stable child: Chromium leaves a flex fieldset's content at height 0 when its own children come and go. */}
      <div className="flex flex-col gap-4">
        <Controller
          name="deliveryMode"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <div role="radiogroup" aria-label={copy.title} className="grid gap-2 sm:grid-cols-2">
                {modes.map((mode) => {
                  const routed = options?.customerSelectsProvider
                    ? null
                    : optionFor(options, { deliveryMode: mode, connectionId: '' });
                  return (
                    <label key={mode} className={CHOICE_CLASS}>
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={field.name}
                          value={mode}
                          checked={field.value === mode}
                          onChange={() => {
                            field.onChange(mode);
                            setValue('connectionId', '');
                            setValue('stopDeskId', '');
                          }}
                          className="accent-primary"
                        />
                        {copy.modes[mode]}
                      </span>
                      {routed ? (
                        <span className="tabular-nums text-muted-foreground">{feeOf(routed)}</span>
                      ) : null}
                    </label>
                  );
                })}
              </div>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        {providers.length > 0 ? (
          <Controller
            name="connectionId"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel>{copy.provider}</FieldLabel>
                <div role="radiogroup" aria-label={copy.provider} className="grid gap-2">
                  {providers.map((option) => (
                    <label key={option.connectionId} className={CHOICE_CLASS}>
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={field.name}
                          value={option.connectionId}
                          checked={field.value === option.connectionId}
                          onChange={() => {
                            field.onChange(option.connectionId);
                            setValue('stopDeskId', '');
                          }}
                          className="accent-primary"
                        />
                        {option.provider.name}
                      </span>
                      <span className="flex flex-col items-end text-muted-foreground tabular-nums">
                        {feeOf(option)}
                        {option.freeShippingMin && !option.freeShipping ? (
                          <span className="text-xs">
                            {fill(copy.freeFrom, {
                              amount: formatPrice(locale, Number(option.freeShippingMin)),
                            })}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  ))}
                </div>
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
        ) : null}
        {chosen?.deliveryMode === 'stop_desk' ? (
          <Controller
            name="stopDeskId"
            control={control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="checkout-stop-desk">{copy.stopDesk}</FieldLabel>
                <select
                  id="checkout-stop-desk"
                  value={field.value}
                  onChange={(event) => field.onChange(event.target.value)}
                  aria-invalid={fieldState.invalid}
                  className={cn(SELECT_CLASS)}
                >
                  <option value="">{copy.chooseStopDesk}</option>
                  {chosen.stopDesks.map((desk) => (
                    <option key={desk.id} value={desk.id}>
                      {desk.address ? `${desk.name} — ${desk.address}` : desk.name}
                    </option>
                  ))}
                </select>
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
        ) : null}
      </div>
    </FieldSet>
  );
};
