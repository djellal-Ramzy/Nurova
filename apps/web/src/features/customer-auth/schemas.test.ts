import { describe, expect, test } from 'vitest';
import { siteConfig } from '@/config/site';
import { en } from '@/i18n/dictionaries/en';
import { googleSignInUrl } from './api';
import { createRegisterSchema, createResetPasswordSchema, customerAuthNotice } from './schemas';

const valid = {
  fullName: 'Amina Benali',
  email: 'amina@example.test',
  phone: '',
  password: 'Sunlit-Courtyard-2026!',
  marketingOptIn: false,
  acceptTerms: true,
};

const messagesOf = (result: { success: boolean; error?: { issues: Array<{ message: string }> } }): string[] =>
  result.error?.issues.map((issue) => issue.message) ?? [];

describe('registration form', () => {
  const schema = createRegisterSchema(en);

  test('accepts a complete form', () => {
    expect(schema.safeParse(valid).success).toBe(true);
  });

  test('requires accepting the terms', () => {
    expect(messagesOf(schema.safeParse({ ...valid, acceptTerms: false }))).toContain(en.validation.termsRequired);
  });

  test('applies the password policy', () => {
    expect(schema.safeParse({ ...valid, password: 'short' }).success).toBe(false);
  });

  test('refuses a password containing the name', () => {
    expect(schema.safeParse({ ...valid, password: 'Benali-Benali-2026!' }).success).toBe(false);
  });

  test('accepts an Algerian number in any usual form and stores it as +213', () => {
    const parsed = schema.parse({ ...valid, phone: '0555 12 34 56' });
    expect(parsed.phone).toBe('+213555123456');
  });

  test('refuses a number that is not Algerian', () => {
    expect(messagesOf(schema.safeParse({ ...valid, phone: '+33 6 12 34 56 78' }))).toContain(en.validation.algerianPhone);
  });
});

describe('new password form', () => {
  const schema = createResetPasswordSchema(en);

  test('requires both entries to match', () => {
    const result = schema.safeParse({ newPassword: 'Sunlit-Courtyard-2026!', confirm: 'Sunlit-Courtyard-2027!' });
    expect(messagesOf(result)).toContain(en.validation.passwordsDiffer);
  });
});

describe('Google sign-in', () => {
  test('is a full-page link to the API, in the page language', () => {
    expect(googleSignInUrl('ar')).toBe(`${siteConfig.apiUrl}/api/customer/auth/google/start?locale=ar`);
  });

  test('a failed Google round trip shows a localized message', () => {
    expect(customerAuthNotice(new URLSearchParams('error=google'), en)).toBe(en.customer.google.failed);
    expect(customerAuthNotice(new URLSearchParams(''), en)).toBeNull();
  });
});
