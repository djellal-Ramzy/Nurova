import type {
  PermissionKey,
  ShippingConnectionView,
  ShippingCredentialField,
  ShippingDataSource,
  ShippingImportResult,
  ShippingProviderItem,
  RateSource,
} from '@nuvora/contracts';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill } from '@/i18n/format';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';

type ShippingCopy = Dictionary['admin']['shipping'];

/** The catalogue's catch-all entry has no brand name, so it is shown in the reader's language. */
const OTHER_CARRIER_CODE = 'other_carrier';

export const providerName = (provider: { code: string; name: string }, copy: ShippingCopy): string =>
  provider.code === OTHER_CARRIER_CODE ? copy.catalogue.otherCarrier : provider.name;

/** A connection form: every credential field starts empty — stored secrets are never sent back to the browser. */
export const emptyCredentialDraft = (fields: readonly ShippingCredentialField[]): Record<string, string> => Object.fromEntries(fields.map((field) => [field.key, '']));

/** What is sent: trimmed values, empty optional fields left out (the API rejects unknown or missing required ones). */
export const credentialsToSend = (fields: readonly ShippingCredentialField[], draft: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(fields.flatMap((field) => {
    const value = (draft[field.key] ?? '').trim();
    return value === '' && !field.required ? [] : [[field.key, value]];
  }));

export const credentialsComplete = (fields: readonly ShippingCredentialField[], draft: Readonly<Record<string, string>>): boolean =>
  fields.every((field) => !field.required || (draft[field.key] ?? '').trim() !== '');

export type ActionKey = 'test' | 'toggle' | 'makeDefault' | 'rotate' | 'disconnect' | 'editMethods' | 'syncLocations' | 'syncRates' | 'import';
export type ActionReason = 'unsupported' | 'needsIntegrations' | 'unavailable' | 'readOnly';
export type ActionState = { enabled: boolean; reason: ActionReason | null };

const allowed: ActionState = { enabled: true, reason: null };
const refused = (reason: ActionReason): ActionState => ({ enabled: false, reason });

/**
 * What staff may do with a connection, and why not otherwise — mirrors the
 * API's rules so buttons are disabled with a reason instead of failing.
 * The API still decides.
 */
export const connectionActions = (
  connection: ShippingConnectionView,
  provider: ShippingProviderItem | undefined,
  permissions: readonly PermissionKey[],
): Readonly<Record<ActionKey, ActionState>> => {
  const canManage = permissions.includes('shipping.manage');
  const canIntegrate = permissions.includes('integrations.manage');
  const disconnected = connection.status === 'disconnected';
  const disabled = connection.status === 'disabled';
  const isApi = connection.connectionMode === 'api';
  const operations = isApi ? provider?.operations : null;
  const manage = (state: ActionState): ActionState => (canManage ? state : refused('readOnly'));
  const usable = (state: ActionState): ActionState => (disconnected || disabled ? refused('unavailable') : state);
  const providerOffers = (supported: boolean | undefined): ActionState => (supported ? allowed : refused('unsupported'));
  const notDisconnected = (state: ActionState): ActionState => (disconnected ? refused('unavailable') : state);
  const integrations: ActionState = canIntegrate ? allowed : refused('needsIntegrations');
  return {
    test: manage(usable(allowed)),
    toggle: manage(notDisconnected(allowed)),
    makeDefault: manage(usable(connection.isDefault ? refused('unavailable') : allowed)),
    // Only API connections hold credentials.
    rotate: manage(notDisconnected(isApi ? integrations : refused('unsupported'))),
    disconnect: manage(notDisconnected(isApi ? integrations : allowed)),
    editMethods: manage(notDisconnected(allowed)),
    syncLocations: manage(usable(providerOffers(operations?.getLocations))),
    syncRates: manage(usable(providerOffers(operations?.getRates))),
    import: manage(notDisconnected(allowed)),
  };
};

export const actionHint = (state: ActionState, copy: ShippingCopy, connection: ShippingConnectionView): string | undefined => {
  if (!state.reason) return undefined;
  if (state.reason === 'unsupported') return copy.detail.unsupported;
  if (state.reason === 'needsIntegrations') return copy.detail.needsIntegrations;
  if (state.reason === 'unavailable') return fill(copy.detail.unavailable, { status: copy.connections.statuses[connection.status] });
  return undefined;
};

// An amount typed by staff: digits, optionally a dot and one or two decimals. Matches "600", "650.5", "650.50"; rejects "-1", "6,5", "1.234".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B1%2C9%7D(%5C.%5Cd%7B1%2C2%7D)%3F%24&testString=600%0A650.5%0A650.50%0A-1%0A6%2C5%0A1.234
const AMOUNT_INPUT = /^\d{1,9}(\.\d{1,2})?$/;
const MONEY_DECIMALS = 2;

/** "650.5" → "650.50" as text (no floating point); null when it is not an amount. */
export const toAmount = (input: string): string | null => {
  const value = input.trim();
  if (!AMOUNT_INPUT.test(value)) return null;
  const [units = '0', cents = ''] = value.split('.');
  return `${units}.${cents.padEnd(MONEY_DECIMALS, '0')}`;
};

// Anything but a digit, to keep a grams field numeric. Matches "a", " ", "."; rejects "7".
// https://regex101.com/?flavor=javascript&flags=g&regex=%5CD&testString=1%20000g
const NON_DIGITS = /\D/g;

export const digitsOnly = (input: string): string => input.replace(NON_DIGITS, '');

/** Where a row came from, as staff see it: provider (API or sync), file, or manual. */
export const sourceLabel = (source: ShippingDataSource | RateSource, copy: ShippingCopy): string => copy.sources[source];

const SOURCE_VARIANTS: Readonly<Record<ShippingDataSource | RateSource, 'default' | 'secondary' | 'outline'>> = {
  provider_api: 'default',
  api_sync: 'default',
  provider_file: 'secondary',
  manual: 'outline',
};

export const sourceVariant = (source: ShippingDataSource | RateSource): 'default' | 'secondary' | 'outline' => SOURCE_VARIANTS[source];

/** One line per problem, in file order: "Line 4 · commune_code: This commune is not in the wilaya". */
export const importProblems = (result: ShippingImportResult, copy: ShippingCopy): string[] =>
  result.errors
    .toSorted((a, b) => a.line - b.line)
    .map((error) => `${fill(copy.import.line, { line: error.line })}${error.field ? ` · ${error.field}` : ''}: ${error.message}`);

export const importSummary = (result: ShippingImportResult, copy: ShippingCopy): string => {
  if (result.errors.length > 0) return fill(copy.import.invalid, { count: result.errors.length });
  if (result.applied && result.counts) return fill(copy.import.applied, { saved: result.counts.saved, kept: result.counts.keptOther, deactivated: result.counts.deactivated });
  return fill(copy.import.valid, { rows: result.rowCount });
};

const isShippingCode = (code: unknown, copy: ShippingCopy): code is keyof ShippingCopy['errors'] => typeof code === 'string' && code in copy.errors;

/** Shipping-specific codes get their own message; everything else falls back to the shared one. */
export const shippingError = (error: unknown, t: Dictionary): string => {
  const code = error instanceof ApiError ? error.extras.code : undefined;
  return isShippingCode(code, t.admin.shipping) ? t.admin.shipping.errors[code] : errorMessage(error, t.errors);
};

/** Per-field messages of a 400 (the API's `fields`), to show next to the inputs. */
export const fieldErrors = (error: unknown): Record<string, string> => {
  const fields = error instanceof ApiError ? error.extras.fields : undefined;
  if (typeof fields !== 'object' || fields === null) return {};
  return Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
};
