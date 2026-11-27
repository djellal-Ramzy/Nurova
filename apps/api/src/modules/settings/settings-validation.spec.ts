import { STORE_SETTINGS } from '@nuvora/contracts';
import { applyPatch, defaultsOf, readStored } from './settings-validation.js';

const EXPIRY = STORE_SETTINGS.confirmation.expiryHours;
const NEW_EXPIRY = 48;
const CONNECTION_ID = '0190f1c2-7a3b-7c4d-8e5f-0123456789ab';
const NOT_AN_INTEGER = 2.5;

// The defaults agreed with the owner (spec §4): pinned here so a change is deliberate.
const AGREED_EXPIRY_HOURS = 72;
const AGREED_CALL_ATTEMPTS = 4;
const AGREED_CALL_LOCK_MINUTES = 10;
const AGREED_CALLBACK_REMINDER_MINUTES = 15;
const AGREED_PARCEL_WEIGHT_GRAMS = 1000;
const AGREED_RATE_MAX_AGE_HOURS = 168;

describe('settings validation', () => {
  it('defaults come from the shared definitions', () => {
    expect(defaultsOf('confirmation')).toEqual({
      expiryHours: AGREED_EXPIRY_HOURS,
      maxCallAttempts: AGREED_CALL_ATTEMPTS,
      callLockMinutes: AGREED_CALL_LOCK_MINUTES,
      callbackReminderMinutes: AGREED_CALLBACK_REMINDER_MINUTES,
    });
    expect(defaultsOf('auto_confirmation').enabled).toBe(false);
    expect(defaultsOf('shipping')).toEqual({ customerSelectsProvider: false, defaultParcelWeightGrams: AGREED_PARCEL_WEIGHT_GRAMS, rateMaxAgeHours: AGREED_RATE_MAX_AGE_HOURS });
    expect(defaultsOf('notifications')).toEqual({ smsEnabled: false, smsConnectionId: null, whatsappEnabled: false, whatsappConnectionId: null });
  });

  it('applies a partial change onto the current values', () => {
    const result = applyPatch('confirmation', defaultsOf('confirmation'), { expiryHours: NEW_EXPIRY });
    expect(result).toEqual({ ok: true, values: { ...defaultsOf('confirmation'), expiryHours: NEW_EXPIRY }, changed: ['expiryHours'] });
  });

  it('reports every invalid field at once, by name', () => {
    const result = applyPatch('confirmation', defaultsOf('confirmation'), {
      expiryHours: EXPIRY.max + 1,
      maxCallAttempts: NOT_AN_INTEGER,
      callLockMinutes: '10',
      unknownKey: true,
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors).toSorted()).toEqual(['callLockMinutes', 'expiryHours', 'maxCallAttempts', 'unknownKey']);
  });

  it('checks enums, booleans, decimals and references', () => {
    const enumResult = applyPatch('phone_verification', defaultsOf('phone_verification'), { mode: 'always' });
    const boolResult = applyPatch('auto_confirmation', defaultsOf('auto_confirmation'), { enabled: 'yes' });
    const decimalResults = ['15000', '-1.00', '1e5', '99999999.00'].map((maxTotal) => applyPatch('auto_confirmation', defaultsOf('auto_confirmation'), { maxTotal }));
    const refResult = applyPatch('notifications', defaultsOf('notifications'), { smsConnectionId: 'not-a-uuid' });
    [enumResult, boolResult, refResult, ...decimalResults].forEach((result) => expect(result.ok).toBe(false));
    expect(applyPatch('auto_confirmation', defaultsOf('auto_confirmation'), { maxTotal: '25000.50' }).ok).toBe(true);
    expect(applyPatch('notifications', defaultsOf('notifications'), { smsConnectionId: CONNECTION_ID }).ok).toBe(true);
    expect(applyPatch('notifications', defaultsOf('notifications'), { smsConnectionId: null }).ok).toBe(true);
  });

  it('refuses a body that is not an object', () => {
    [null, [], 'x'].forEach((body) => expect(applyPatch('privacy', defaultsOf('privacy'), body).ok).toBe(false));
  });

  it('an unchanged value is not reported as changed', () => {
    const result = applyPatch('confirmation', defaultsOf('confirmation'), { expiryHours: EXPIRY.default });
    expect(result.ok && result.changed).toEqual([]);
  });

  it('reads stored rows over defaults, ignoring unknown keys and invalid stored values', () => {
    const values = readStored('confirmation', [
      { key: 'expiryHours', value: NEW_EXPIRY },
      { key: 'maxCallAttempts', value: 'broken' },
      { key: 'retired', value: 1 },
    ]);
    expect(values).toEqual({ ...defaultsOf('confirmation'), expiryHours: NEW_EXPIRY });
  });
});
