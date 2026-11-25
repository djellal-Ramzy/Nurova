import 'reflect-metadata';
import { validateEnvironment } from './env.config.js';

/** Above the 32-character minimum for JWT secrets. */
const SECRET_LENGTH = 40;

const BASE = {
  DATABASE_URL: 'postgresql://app@localhost:5432/nuvora',
  JWT_ACCESS_SECRET: 'a'.repeat(SECRET_LENGTH),
  JWT_REFRESH_SECRET: 'b'.repeat(SECRET_LENGTH),
};

describe('validateEnvironment — e-mail', () => {
  it('defaults to the log transport outside production', () => {
    expect(validateEnvironment({ ...BASE, NODE_ENV: 'development' }).EMAIL_TRANSPORT).toBe('log');
  });

  it('refuses EMAIL_TRANSPORT=log in production', () => {
    expect(() => validateEnvironment({ ...BASE, NODE_ENV: 'production', EMAIL_TRANSPORT: 'log' })).toThrow(
      'EMAIL_TRANSPORT',
    );
  });

  it('requires BREVO_API_KEY when EMAIL_TRANSPORT=brevo', () => {
    expect(() => validateEnvironment({ ...BASE, EMAIL_TRANSPORT: 'brevo' })).toThrow('BREVO_API_KEY');
  });

  it('accepts the Brevo transport with its key', () => {
    const env = validateEnvironment({ ...BASE, NODE_ENV: 'production', EMAIL_TRANSPORT: 'brevo', BREVO_API_KEY: 'xkeysib-1' });
    expect(env.EMAIL_TRANSPORT).toBe('brevo');
  });

  it('refuses an unknown transport', () => {
    expect(() => validateEnvironment({ ...BASE, EMAIL_TRANSPORT: 'smtp' })).toThrow('EMAIL_TRANSPORT');
  });
});
