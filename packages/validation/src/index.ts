export const emailSchema = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isValidEmail = (value: string): boolean => emailSchema.test(value);

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

export * from './password-policy.js';
export * from './phone.js';
export * from './catalog.js';
export * from './content.js';
export * from './discounts.js';
