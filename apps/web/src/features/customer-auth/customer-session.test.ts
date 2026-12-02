import type { CustomerAccessTokenResponse } from '@nuvora/contracts';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { sessionStore } from '@/features/auth/session/session-store';
import { verifyEmail } from './api';
import { readCustomerCsrfToken } from './session/customer-csrf';
import {
  customerAuthorizedRequest,
  customerSessionStore,
  forgetCustomerSession,
  restoreCustomerSession,
} from './session/customer-session-store';

const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const ACCESS_TOKEN_TTL_SECONDS = 900;

const grant = (accessToken: string): CustomerAccessTokenResponse => ({
  accessToken,
  tokenType: 'Bearer',
  expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  customer: {
    id: 'c1',
    email: 'amina@example.test',
    fullName: 'Amina',
    phone: null,
    locale: 'ar',
    emailVerified: true,
    hasPassword: true,
    marketingEmailOptIn: false,
    onboardingComplete: true,
    createdAt: '2026-11-25T00:00:00.000Z',
  },
});

type Call = { url: string; init: RequestInit };

/** A fake API: answers are queued in order; every call is recorded. */
const fakeApi = (answers: Array<{ status: number; body?: unknown }>) => {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const answer = answers.shift() ?? { status: HTTP_UNAUTHORIZED };
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status });
  });
  return calls;
};

describe('customer CSRF cookie', () => {
  test('reads the customer cookie, never the staff one', () => {
    expect(readCustomerCsrfToken('nv_ccsrf=abc')).toBe('abc');
    expect(readCustomerCsrfToken('__Secure-nv_ccsrf=xyz')).toBe('xyz');
    expect(readCustomerCsrfToken('nv_csrf=staff')).toBeNull();
  });
});

describe('customer session', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { cookie: 'nv_ccsrf=csrf-1' });
    forgetCustomerSession('signed-out');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('restores itself from the refresh cookie, with the CSRF header, keeping the token in memory', async () => {
    const calls = fakeApi([{ status: HTTP_OK, body: grant('token-1') }]);
    const state = await restoreCustomerSession();

    expect(state).toMatchObject({ status: 'authenticated', accessToken: 'token-1', customer: { email: 'amina@example.test' } });
    expect(calls[0]?.url).toContain('/api/customer/auth/refresh');
    expect(calls[0]?.init.credentials).toBe('include');
    expect(new Headers(calls[0]?.init.headers).get('x-csrf-token')).toBe('csrf-1');
  });

  test('is anonymous when there is no session to restore', async () => {
    fakeApi([{ status: HTTP_UNAUTHORIZED }]);
    await expect(restoreCustomerSession()).resolves.toMatchObject({ status: 'anonymous' });
  });

  test('refreshes once on a 401, then replays the request with the new token', async () => {
    const calls = fakeApi([
      { status: HTTP_OK, body: grant('token-1') },
      { status: HTTP_UNAUTHORIZED },
      { status: HTTP_OK, body: grant('token-2') },
      { status: HTTP_OK, body: { ok: true } },
    ]);
    await restoreCustomerSession();
    await expect(customerAuthorizedRequest('/customer/me/addresses')).resolves.toEqual({ ok: true });
    expect(new Headers(calls[3]?.init.headers).get('authorization')).toBe('Bearer token-2');
  });

  test('signs out locally when the refresh fails too', async () => {
    fakeApi([{ status: HTTP_OK, body: grant('token-1') }, { status: HTTP_UNAUTHORIZED }, { status: HTTP_UNAUTHORIZED }]);
    await restoreCustomerSession();
    await expect(customerAuthorizedRequest('/customer/me')).rejects.toMatchObject({ status: HTTP_UNAUTHORIZED });
    expect(customerSessionStore.getSnapshot()).toMatchObject({ status: 'anonymous', reason: 'expired' });
  });

  test('never touches the back-office session', async () => {
    fakeApi([{ status: HTTP_OK, body: grant('token-1') }]);
    await restoreCustomerSession();
    expect(sessionStore.getSnapshot()).toEqual({ status: 'unknown' });
  });
});

describe('e-mail verification', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('sends the link token together with the password chosen at sign-up', async () => {
    const calls = fakeApi([{ status: HTTP_OK, body: grant('token-1') }]);
    await verifyEmail('link-token', 'Sunlit-Courtyard-2026!');
    expect(calls[0]?.url).toContain('/api/customer/auth/verify-email');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ token: 'link-token', password: 'Sunlit-Courtyard-2026!' });
  });
});
