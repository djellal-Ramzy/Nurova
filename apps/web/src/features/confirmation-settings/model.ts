import { STORE_SETTINGS, type SettingField } from '@nuvora/contracts';
import { fill } from '@/i18n/format';
import { ApiError } from '@/services/api/api-error';
import type { ConfirmationNamespace } from './api';

/** What an input holds while being edited: text for numbers and amounts, a flag for switches, a value for choices. */
export type DraftValue = string | boolean;
export type Draft = Record<string, DraftValue>;

export type FieldEntry = { key: string; field: SettingField };

const CENTS_PER_DINAR = 100;
// A DZD amount with exactly two decimals, like the API expects. Matches "0.00", "15000.00"; rejects "15000", "1.5", "-1.00".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B%5C.%5Cd%7B2%7D%24&testString=0.00%0A15000.00%0A15000%0A1.5%0A-1.00
const AMOUNT = /^\d+\.\d{2}$/;
// Digits only, for whole numbers. Matches "72"; rejects "7.2", "-1", "".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B%24&testString=72%0A7.2%0A-1
const WHOLE = /^\d+$/;

const toCents = (amount: string): number => Math.round(Number(amount) * CENTS_PER_DINAR);

/** The namespace's fields in definition order (the shared definitions are the single source of kinds and limits). */
export const fieldsOf = (namespace: ConfirmationNamespace): FieldEntry[] =>
  Object.entries(STORE_SETTINGS[namespace] as Readonly<Record<string, SettingField>>).map(([key, field]) => ({ key, field }));

const toDraftValue = (field: SettingField, value: unknown): DraftValue => (field.kind === 'boolean' ? value === true : String(value ?? ''));

export const draftOf = (namespace: ConfirmationNamespace, values: Readonly<Record<string, unknown>>): Draft =>
  Object.fromEntries(fieldsOf(namespace).map(({ key, field }) => [key, toDraftValue(field, values[key])]));

type Messages = { invalidNumber: string; invalidAmount: string };

/** The message to show under an input, or null when its value fits the definition. */
export const problemOf = (field: SettingField, value: DraftValue, messages: Messages): string | null => {
  if (field.kind === 'int') {
    const fits = typeof value === 'string' && WHOLE.test(value) && Number(value) >= field.min && Number(value) <= field.max;
    return fits ? null : fill(messages.invalidNumber, { min: field.min, max: field.max });
  }
  if (field.kind === 'decimal') {
    const fits = typeof value === 'string' && AMOUNT.test(value) && toCents(value) >= toCents(field.min) && toCents(value) <= toCents(field.max);
    return fits ? null : fill(messages.invalidAmount, { min: field.min, max: field.max });
  }
  return null;
};

/** The request body: every field, typed as the API expects. */
export const payloadOf = (namespace: ConfirmationNamespace, draft: Draft): Record<string, unknown> =>
  Object.fromEntries(fieldsOf(namespace).map(({ key, field }) => [key, field.kind === 'int' ? Number(draft[key]) : draft[key]]));

/** Per-field messages of a 400 invalid_settings (the API's `fields`). */
export const serverFieldErrors = (error: unknown): Record<string, string> => {
  const fields = error instanceof ApiError ? error.extras.fields : undefined;
  if (typeof fields !== 'object' || fields === null) return {};
  return Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
};
