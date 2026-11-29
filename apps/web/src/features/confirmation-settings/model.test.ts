import { STORE_SETTINGS } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { draftOf, fieldsOf, payloadOf, problemOf } from './model';

const DELIVERED_ORDERS = 3;
const MESSAGES = { invalidNumber: 'number {min}-{max}', invalidAmount: 'amount {min}-{max}' };

describe('confirmation settings model', () => {
  it('lists the fields in definition order from the shared settings', () => {
    expect(fieldsOf('auto_confirmation').map(({ key }) => key)).toEqual(Object.keys(STORE_SETTINGS.auto_confirmation));
  });

  it('whole numbers must fit the limits', () => {
    const field = STORE_SETTINGS.confirmation.expiryHours;
    expect(problemOf(field, '72', MESSAGES)).toBeNull();
    expect(problemOf(field, '0', MESSAGES)).toBe(`number ${field.min}-${field.max}`);
    expect(problemOf(field, '7.5', MESSAGES)).not.toBeNull();
    expect(problemOf(field, '', MESSAGES)).not.toBeNull();
  });

  it('amounts need two decimals and must fit the limits', () => {
    const field = STORE_SETTINGS.auto_confirmation.maxTotal;
    expect(problemOf(field, '15000.00', MESSAGES)).toBeNull();
    expect(problemOf(field, '15000', MESSAGES)).not.toBeNull();
    expect(problemOf(field, '-1.00', MESSAGES)).not.toBeNull();
  });

  it('round-trips values to the typed request body', () => {
    const values = { enabled: true, maxTotal: '9000.00', maxRiskLevel: 'low', minDeliveredOrders: DELIVERED_ORDERS, requirePhoneVerified: false };
    expect(payloadOf('auto_confirmation', draftOf('auto_confirmation', values))).toEqual(values);
  });
});
