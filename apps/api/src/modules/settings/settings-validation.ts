import { STORE_SETTINGS, type SettingField, type SettingsFieldErrors, type SettingsNamespace, type SettingsValues } from '@nuvora/contracts';

export type PatchResult<N extends SettingsNamespace> =
  | { ok: true; values: SettingsValues<N>; changed: (keyof SettingsValues<N> & string)[] }
  | { ok: false; errors: SettingsFieldErrors };

export type StoredRow = { key: string; value: unknown };

// A DZD amount with exactly two decimals. Matches "0.00", "15000.00"; rejects "15000", "-1.00", "1e5", "1.5".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B%5C.%5Cd%7B2%7D%24&testString=0.00%0A15000.00%0A15000%0A-1.00%0A1e5%0A1.5
const DECIMAL = /^\d+\.\d{2}$/;

// A UUID in canonical form. Matches "0190f1c2-7a3b-7c4d-8e5f-0123456789ab"; rejects "not-a-uuid" and ids without dashes.
// https://regex101.com/?flavor=javascript&flags=i&regex=%5E%5B0-9a-f%5D%7B8%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B12%7D%24&testString=0190f1c2-7a3b-7c4d-8e5f-0123456789ab%0Anot-a-uuid
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CENTS_PER_DINAR = 100;

/** Cents, so decimal strings compare exactly (amounts stay far below 2^53 cents). */
const toCents = (decimal: string): number => Math.round(Number(decimal) * CENTS_PER_DINAR);

const fieldsOf = (namespace: SettingsNamespace): Readonly<Record<string, SettingField>> => STORE_SETTINGS[namespace];

type FieldOfKind<K extends SettingField['kind']> = Extract<SettingField, { kind: K }>;
type Checker<K extends SettingField['kind']> = (field: FieldOfKind<K>, value: unknown) => string | null;

const outOfRange = (min: string | number, max: string | number): string => `Must be between ${min} and ${max}`;

/** One check per field kind: null when the value fits, otherwise the message staff see. */
const CHECKERS: { readonly [K in SettingField['kind']]: Checker<K> } = {
  int: (field, value) => {
    if (typeof value !== 'number' || !Number.isInteger(value)) return 'Must be a whole number';
    return value < field.min || value > field.max ? outOfRange(field.min, field.max) : null;
  },
  boolean: (_field, value) => (typeof value === 'boolean' ? null : 'Must be true or false'),
  enum: (field, value) => (typeof value === 'string' && field.values.includes(value) ? null : `Must be one of: ${field.values.join(', ')}`),
  decimal: (field, value) => {
    if (typeof value !== 'string' || !DECIMAL.test(value)) return 'Must be an amount with two decimals, like "15000.00"';
    return toCents(value) < toCents(field.min) || toCents(value) > toCents(field.max) ? outOfRange(field.min, field.max) : null;
  },
  reference: (_field, value) => (value === null || (typeof value === 'string' && UUID.test(value)) ? null : 'Must be an id or null'),
};

const problemWith = (field: SettingField, value: unknown): string | null => (CHECKERS[field.kind] as Checker<SettingField['kind']>)(field as never, value);

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const defaultsOf = <N extends SettingsNamespace>(namespace: N): SettingsValues<N> =>
  Object.fromEntries(Object.entries(fieldsOf(namespace)).map(([key, field]) => [key, field.default])) as SettingsValues<N>;

/**
 * The namespace's values from its stored rows over the defaults. A key the
 * definitions no longer have is ignored; a stored value that no longer fits
 * (a limit tightened since) falls back to the default.
 */
export const readStored = <N extends SettingsNamespace>(namespace: N, rows: readonly StoredRow[]): SettingsValues<N> => {
  const fields = fieldsOf(namespace);
  const stored = rows.filter((row) => row.key in fields && problemWith(fields[row.key] as SettingField, row.value) === null);
  return { ...defaultsOf(namespace), ...Object.fromEntries(stored.map((row) => [row.key, row.value])) };
};

/**
 * Applies a partial change onto the current values: every field is checked
 * (unknown keys included) and every problem reported at once. `changed`
 * lists the keys whose value actually differs.
 */
export const applyPatch = <N extends SettingsNamespace>(namespace: N, current: SettingsValues<N>, patch: unknown): PatchResult<N> => {
  if (!isPlainObject(patch)) return { ok: false, errors: { _: 'Send an object of setting values' } };
  const fields = fieldsOf(namespace);
  const errors = Object.fromEntries(
    Object.entries(patch).flatMap(([key, value]) => {
      const field = fields[key];
      const problem = field ? problemWith(field, value) : 'Unknown setting';
      return problem ? [[key, problem]] : [];
    }),
  );
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const values = { ...current, ...patch } as SettingsValues<N>;
  const changed = Object.keys(patch).filter((key) => patch[key] !== (current as Record<string, unknown>)[key]) as (keyof SettingsValues<N> & string)[];
  return { ok: true, values, changed };
};
