import type { PermissionKey } from '@nuvora/contracts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { LIVE_NAV } from '@/features/admin/navigation';
import { hasPermission } from '@/features/auth/use-session';
import { requestStaffPasswordReset } from './api';
import { canManageCustomerAccounts } from './access';

const HTTP_ACCEPTED = 202;

const visibleKeys = (permissions: readonly PermissionKey[]): string[] =>
  LIVE_NAV.filter((item) => hasPermission({ permissions: [...permissions] }, ...item.permissions)).map((item) => item.key);

describe('customer accounts in the back office', () => {
  test('the menu item shows only with customers.read', () => {
    expect(visibleKeys(['customers.read'])).toContain('customerAccounts');
    expect(visibleKeys(['users.read'])).not.toContain('customerAccounts');
  });

  test('status and session actions need customers.write', () => {
    expect(canManageCustomerAccounts({ permissions: ['customers.read'] })).toBe(false);
    expect(canManageCustomerAccounts({ permissions: ['customers.read', 'customers.write'] })).toBe(true);
  });
});

describe('owner password reset', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('asks the API for a link, without credentials', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ status: 'check_your_email' }), { status: HTTP_ACCEPTED });
    });
    await requestStaffPasswordReset('owner@nuvora.test');
    expect(calls[0]?.url).toContain('/api/auth/password/forgot');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ email: 'owner@nuvora.test' });
    expect(calls[0]?.init.credentials).toBe('omit');
  });
});
