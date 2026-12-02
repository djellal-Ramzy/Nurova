import { CARRIER_REPORTED_STATUSES, SHIPPING_OPERATIONS, type ShippingOperation } from '@nuvora/contracts';
import {
  PROVIDER_ERROR_KINDS,
  type CreateShipmentRequest,
  type ProviderContext,
  type ProviderResult,
  type ShippingProviderAdapter,
} from '../../src/modules/shipping/core/provider-adapter.js';

export type ContractSetup = {
  adapter: ShippingProviderAdapter;
  /** Built lazily: the test app exists only once the suite runs. */
  context: () => ProviderContext;
  /** Raw statuses the provider documents; each must map to a NUVORA status. */
  knownRawStatuses: readonly string[];
};

const SAMPLE_WEIGHT_GRAMS = 1000;

const SAMPLE_REF = { externalId: null, trackingNumber: 'CONTRACT-1' } as const;
const SAMPLE_SHIPMENT: CreateShipmentRequest = {
  reference: 'shipment:contract:1',
  orderNumber: 'NV-2026-000001',
  recipient: { fullName: 'Contract Test', phoneE164: '+213555000000', phoneAltE164: null },
  destination: { externalWilayaCode: 'W16', externalCommuneCode: null, addressLine: 'Rue du test', deliveryMode: 'home', externalStopDeskId: null },
  parcel: { weightGrams: SAMPLE_WEIGHT_GRAMS, description: 'Test parcel', declaredValue: '1000.00' },
  codAmount: '1000.00',
  note: null,
};

/** Calls each operation with neutral arguments, so the suite can check how every adapter answers. */
const CALLS: Readonly<Record<ShippingOperation, (adapter: ShippingProviderAdapter, ctx: ProviderContext) => Promise<ProviderResult<unknown>>>> = {
  testConnection: (adapter, ctx) => adapter.testConnection(ctx),
  getLocations: (adapter, ctx) => adapter.getLocations(ctx),
  getRates: (adapter, ctx) => adapter.getRates(ctx, { fromWilayaCode: null, toWilayaCode: 'W16', toCommuneCode: null, weightGrams: SAMPLE_WEIGHT_GRAMS }),
  createShipment: (adapter, ctx) => adapter.createShipment(ctx, SAMPLE_SHIPMENT),
  cancelShipment: (adapter, ctx) => adapter.cancelShipment(ctx, SAMPLE_REF),
  trackShipment: (adapter, ctx) => adapter.trackShipment(ctx, [SAMPLE_REF]),
  getShippingLabel: (adapter, ctx) => adapter.getShippingLabel(ctx, SAMPLE_REF),
  handleWebhook: (adapter, ctx) => adapter.handleWebhook(ctx, { method: 'POST', headers: {}, rawBody: Buffer.from('{}'), query: {} }),
};

const isWellFormed = (result: ProviderResult<unknown>): boolean =>
  result.ok || ((PROVIDER_ERROR_KINDS as readonly string[]).includes(result.error.kind) && result.error.message.length > 0);

/**
 * What every shipping adapter must satisfy, real or mock: a complete
 * definition, capabilities that cover every operation and agree with what
 * the adapter does, "unsupported" (never an exception or a guess) for what
 * it does not do, and a status mapping that never invents statuses.
 */
export const describeProviderContract = (name: string, setup: () => ContractSetup): void => {
  describe(`provider contract: ${name}`, () => {
    it('has a complete definition', () => {
      const { definition } = setup().adapter;
      expect(definition.family.length).toBeGreaterThan(0);
      expect(['direct', 'aggregator', 'manual']).toContain(definition.integrationMode);
      const keys = definition.credentialFields.map((field) => field.key);
      expect(new Set(keys).size).toBe(keys.length);
      definition.credentialFields.forEach((field) => expect(typeof field.secret).toBe('boolean'));
    });

    it('declares every operation, supported or not', () => {
      expect(Object.keys(setup().adapter.getCapabilities().operations).toSorted()).toEqual([...SHIPPING_OPERATIONS].toSorted());
    });

    it('answers "unsupported" for every operation it does not declare, and well-formed results for the others', async () => {
      const { adapter, context } = setup();
      const { operations } = adapter.getCapabilities();
      await Promise.all(
        SHIPPING_OPERATIONS.map(async (operation) => {
          const result = await CALLS[operation](adapter, context());
          if (operations[operation]) {
            expect(isWellFormed(result), `${operation} result`).toBe(true);
            if (!result.ok) expect(result.error.kind, `${operation} must not claim to be unsupported`).not.toBe('unsupported');
          } else {
            expect(result, `${operation} must be unsupported`).toMatchObject({ ok: false, error: { kind: 'unsupported' } });
          }
        }),
      );
    });

    it('maps documented statuses to NUVORA statuses and never guesses an unknown one', () => {
      const { adapter, knownRawStatuses } = setup();
      knownRawStatuses.forEach((raw) => expect(CARRIER_REPORTED_STATUSES).toContain(adapter.mapStatus(raw)));
      expect(adapter.mapStatus('a-status-nobody-documented')).toBeNull();
    });
  });
};
