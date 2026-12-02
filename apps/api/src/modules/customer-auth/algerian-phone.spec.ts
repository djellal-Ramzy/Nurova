import { normalizeAlgerianPhone } from '@nuvora/validation';

describe('normalizeAlgerianPhone', () => {
  it.each([
    ['0555123456', '+213555123456'],
    ['0555 12 34 56', '+213555123456'],
    ['0661-12-34-56', '+213661123456'],
    ['+213 7 71 23 45 67', '+213771234567'],
    ['00213555123456', '+213555123456'],
    ['213555123456', '+213555123456'],
    ['021 23 45 67', '+21321234567'],
    ['023456789', '+21323456789'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeAlgerianPhone(input)).toBe(expected);
  });

  // Mobile: 9 digits after the 0, starting with 5, 6 or 7. Landline: 8 digits, starting with 2, 3 or 4.
  it.each(['12345', '0155123456', '+33612345678', '05551234567', '0855123456', '05512345', 'phone', ''])('rejects %s', (input) => {
    expect(normalizeAlgerianPhone(input)).toBeNull();
  });
});
