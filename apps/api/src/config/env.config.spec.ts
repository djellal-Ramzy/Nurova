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
    const env = validateEnvironment({
      ...BASE,
      NODE_ENV: 'production',
      EMAIL_TRANSPORT: 'brevo',
      BREVO_API_KEY: 'xkeysib-1',
      PUBLIC_WEB_URL: 'https://shop.example.dz',
      PUBLIC_API_URL: 'https://api.example.dz',
      EMAIL_FROM: 'NUVORA <no-reply@mail.example.dz>',
    });
    expect(env.EMAIL_TRANSPORT).toBe('brevo');
  });

  it('refuses localhost links and sender in production', () => {
    const production = { ...BASE, NODE_ENV: 'production', EMAIL_TRANSPORT: 'brevo', BREVO_API_KEY: 'xkeysib-1' };
    expect(() => validateEnvironment(production)).toThrow('PUBLIC_WEB_URL');
    expect(() =>
      validateEnvironment({
        ...production,
        PUBLIC_WEB_URL: 'https://shop.example.dz',
        PUBLIC_API_URL: 'https://api.example.dz',
        EMAIL_FROM: 'NUVORA <no-reply@mail.example.dz>',
      }),
    ).not.toThrow();
  });

  it('refuses an unknown transport', () => {
    expect(() => validateEnvironment({ ...BASE, EMAIL_TRANSPORT: 'smtp' })).toThrow('EMAIL_TRANSPORT');
  });
});
