import type { PermissionKey, ShippingConnectionView, ShippingImportResult, ShippingProviderItem } from '@nuvora/contracts';
import { describe, expect, test } from 'vitest';
import { getDictionary } from '@/i18n/dictionaries';
import { ApiError } from '@/services/api/api-error';
import { connectionActions, credentialsComplete, credentialsToSend, digitsOnly, emptyCredentialDraft, fieldErrors, importProblems, importSummary, providerName, shippingError, sourceLabel, toAmount } from './model';

const t = getDictionary('en');
const FIELDS = [
  { key: 'apiToken', label: 'API token', secret: true, required: true },
  { key: 'shopId', label: 'Shop', secret: false, required: false },
];
const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;
const ROWS = 12;
const LINE_4 = 4;
const LINE_9 = 9;

const connection = (overrides: Partial<ShippingConnectionView> = {}): ShippingConnectionView => ({
  id: 'c1',
  provider: { id: 'p1', code: 'yalidine', name: 'Yalidine Express' },
  label: 'Main',
  connectionMode: 'api',
  status: 'connected',
  enabledModes: ['home', 'stop_desk'],
  isDefault: false,
  fromWilayaId: null,
  lastTestedAt: null,
  lastError: null,
  disconnectedAt: null,
  createdAt: '2026-11-28T00:00:00.000Z',
  maskedCredentials: null,
  ...overrides,
});

const provider = (operations: Partial<NonNullable<ShippingProviderItem['operations']>>): ShippingProviderItem => ({
  id: 'p1',
  code: 'yalidine',
  name: 'Yalidine Express',
  integrationMode: 'direct',
  catalogueStatus: 'adapter_available',
  website: null,
  connectionModes: ['manual', 'api'],
  credentialFields: FIELDS,
  operations: { testConnection: true, getLocations: false, getRates: false, createShipment: false, cancelShipment: false, trackShipment: false, getShippingLabel: false, handleWebhook: false, ...operations },
  apiDeliveryModes: ['home'],
});

const OWNER: PermissionKey[] = ['shipping.read', 'shipping.manage', 'integrations.manage'];
const ORDER_MANAGER: PermissionKey[] = ['shipping.read', 'shipping.manage'];

describe('shipping settings model', () => {
  test('credential fields always start empty: stored secrets are never prefilled', () => {
    expect(emptyCredentialDraft(FIELDS)).toEqual({ apiToken: '', shopId: '' });
  });

  test('sends trimmed credentials, leaves empty optional fields out, requires the required ones', () => {
    expect(credentialsToSend(FIELDS, { apiToken: '  tok  ', shopId: '' })).toEqual({ apiToken: 'tok' });
    expect(credentialsComplete(FIELDS, { apiToken: ' ', shopId: 'x' })).toBe(false);
    expect(credentialsComplete(FIELDS, { apiToken: 'tok', shopId: '' })).toBe(true);
  });

  test('operations the provider does not offer are disabled with that reason', () => {
    const actions = connectionActions(connection(), provider({ getLocations: true }), OWNER);
    expect(actions.syncLocations).toEqual({ enabled: true, reason: null });
    expect(actions.syncRates).toEqual({ enabled: false, reason: 'unsupported' });
    // A manual connection never calls the provider.
    expect(connectionActions(connection({ connectionMode: 'manual' }), provider({ getLocations: true }), OWNER).syncLocations.reason).toBe('unsupported');
  });

  test('credentials need the integrations permission; read-only staff change nothing', () => {
    const manager = connectionActions(connection(), provider({}), ORDER_MANAGER);
    expect(manager.rotate.reason).toBe('needsIntegrations');
    expect(manager.disconnect.reason).toBe('needsIntegrations');
    expect(manager.test.enabled).toBe(true);
    expect(connectionActions(connection({ connectionMode: 'manual' }), provider({}), ORDER_MANAGER).disconnect.enabled).toBe(true);
    expect(connectionActions(connection(), provider({}), ['shipping.read']).test.reason).toBe('readOnly');
  });

  test('a disconnected connection only stays readable', () => {
    const actions = connectionActions(connection({ status: 'disconnected' }), provider({ getLocations: true }), OWNER);
    expect(Object.values(actions).every((state) => !state.enabled)).toBe(true);
  });

  test('reads amounts as text, never through floating point', () => {
    expect(toAmount('600')).toBe('600.00');
    expect(toAmount(' 650.5 ')).toBe('650.50');
    expect(['-1', '6,5', '1.234', ''].map(toAmount)).toEqual([null, null, null, null]);
    expect(digitsOnly('1 000 g')).toBe('1000');
  });

  test('labels every row by its source', () => {
    expect([sourceLabel('provider_api', t.admin.shipping), sourceLabel('api_sync', t.admin.shipping), sourceLabel('provider_file', t.admin.shipping), sourceLabel('manual', t.admin.shipping)]).toEqual(['Provider', 'Provider', 'File', 'Manual']);
  });

  test('import preview lists every problem by line, in file order', () => {
    const result: ShippingImportResult = {
      kind: 'coverage',
      dryRun: true,
      applied: false,
      rowCount: ROWS,
      errors: [
        { line: LINE_9, field: 'wilaya_code', message: 'Unknown wilaya' },
        { line: LINE_4, field: null, message: 'Unknown column: price' },
      ],
      counts: null,
      runId: null,
    };
    expect(importProblems(result, t.admin.shipping)).toEqual(['Line 4: Unknown column: price', 'Line 9 · wilaya_code: Unknown wilaya']);
    expect(importSummary(result, t.admin.shipping)).toBe('2 problem(s) found. Fix the file and check it again.');
    expect(importSummary({ ...result, errors: [] }, t.admin.shipping)).toBe('12 lines checked: ready to import.');
  });

  test('translates shipping error codes and exposes field errors', () => {
    const conflict = new ApiError({ status: HTTP_CONFLICT, messages: [], code: null, violations: [], extras: { code: 'no_api_adapter' } });
    expect(shippingError(conflict, t)).toBe(t.admin.shipping.errors.no_api_adapter);
    const invalid = new ApiError({ status: HTTP_BAD_REQUEST, messages: [], code: null, violations: [], extras: { code: 'invalid_connection', fields: { apiToken: 'Required', bad: 1 } } });
    expect(shippingError(invalid, t)).toBe(t.errors.validation);
    expect(fieldErrors(invalid)).toEqual({ apiToken: 'Required' });
  });

  test('the three languages carry the same shipping copy shape', () => {
    const keys = (value: unknown, prefix = ''): string[] =>
      typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, nested]) => keys(nested, `${prefix}${key}.`)) : [prefix];
    const english = keys(t.admin.shipping).toSorted();
    expect(keys(getDictionary('fr').admin.shipping).toSorted()).toEqual(english);
    expect(keys(getDictionary('ar').admin.shipping).toSorted()).toEqual(english);
  });
});

describe('providerName', () => {
  test('shows brand names as stored and the catch-all entry in the reader language', () => {
    expect(providerName({ code: 'yalidine', name: 'Yalidine Express' }, t.admin.shipping)).toBe('Yalidine Express');
    expect(providerName({ code: 'other_carrier', name: 'Other carrier' }, getDictionary('fr').admin.shipping)).toBe('Autre transporteur');
  });
});
