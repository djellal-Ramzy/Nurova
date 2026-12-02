import type { CheckYourEmailResponse, CustomerAccountDetail, CustomerAccountsPage } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';
import { httpRequest } from '@/services/api/http';

/** Back-office support of customer accounts (customers.read / customers.write, enforced by the API). */
export const listCustomerAccounts = (q: string, page: number): Promise<CustomerAccountsPage> =>
  authorizedRequest('/customer-accounts', { query: { q, page } });

export const getCustomerAccount = (id: string): Promise<CustomerAccountDetail> =>
  authorizedRequest(`/customer-accounts/${encodeURIComponent(id)}`);

export const setCustomerAccountStatus = (id: string, isActive: boolean): Promise<CustomerAccountDetail> =>
  authorizedRequest(`/customer-accounts/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { isActive } });

export const revokeCustomerSessions = (id: string): Promise<void> =>
  authorizedRequest(`/customer-accounts/${encodeURIComponent(id)}/revoke-sessions`, { method: 'POST' });

export const resendCustomerVerification = (id: string): Promise<void> =>
  authorizedRequest(`/customer-accounts/${encodeURIComponent(id)}/resend-verification`, { method: 'POST' });

/** "Forgot password?" on the staff login: only the owner ever receives a link. */
export const requestStaffPasswordReset = (email: string): Promise<CheckYourEmailResponse> =>
  httpRequest('/auth/password/forgot', { method: 'POST', body: { email } });

export const resetStaffPassword = (token: string, newPassword: string): Promise<void> =>
  httpRequest('/auth/password/reset', { method: 'POST', body: { token, newPassword } });
