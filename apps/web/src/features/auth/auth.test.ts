import { describe, expect, test, vi } from 'vitest';
import { safeAdminTarget } from './redirects';
import { hasSessionHint, readCsrfToken } from './session/csrf';
import { createSerializedTask } from './session/serialize';

describe('safeAdminTarget', () => {
  test.each([
    { candidate: '/fr/admin/users?page=2', expected: '/fr/admin/users?page=2' },
    { candidate: '/ar/admin', expected: '/ar/admin' },
    { candidate: 'https://evil.example/fr/admin', expected: '/fr/admin' },
    { candidate: '//evil.example/fr/admin', expected: '/fr/admin' },
    { candidate: '/fr/administrator', expected: '/fr/admin' },
    { candidate: '/fr/shop', expected: '/fr/admin' },
    { candidate: null, expected: '/fr/admin' },
  ])('$candidate → $expected', ({ candidate, expected }) => {
    expect(safeAdminTarget(candidate, 'fr')).toBe(expected);
  });
});

describe('CSRF cookie', () => {
  test('reads the plain and the __Secure- cookie names', () => {
    expect(readCsrfToken('a=1; nv_csrf=abc; b=2')).toBe('abc');
    expect(readCsrfToken('__Secure-nv_csrf=xyz')).toBe('xyz');
    expect(readCsrfToken('other=1')).toBeNull();
  });

  test('the session hint only looks at cookie names', () => {
    expect(hasSessionHint(['nv_locale', 'nv_csrf'])).toBe(true);
    expect(hasSessionHint(['nv_locale'])).toBe(false);
  });
});

describe('createSerializedTask', () => {
  test('concurrent callers share one in-flight run (a second refresh would look like token reuse)', async () => {
    const task = vi.fn(async () => 'token');
    const refresh = createSerializedTask('test-lock', task);
    const results = await Promise.all([refresh(), refresh(), refresh()]);
    expect(results).toEqual(['token', 'token', 'token']);
    expect(task).toHaveBeenCalledTimes(1);
  });

  test('a later call starts a new run once the previous one settled', async () => {
    const task = vi.fn(async () => 'token');
    const refresh = createSerializedTask('test-lock', task);
    const sequentialCalls = 2;
    await refresh();
    await refresh();
    expect(task).toHaveBeenCalledTimes(sequentialCalls);
  });

  test('a failed run does not block the next one', async () => {
    const task = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('token');
    const refresh = createSerializedTask('test-lock', task);
    await expect(refresh()).rejects.toThrow('offline');
    await expect(refresh()).resolves.toBe('token');
  });
});
