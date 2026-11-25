import type {
  AccountAddressRequest,
  AccountAddressResponse,
  CheckYourEmailResponse,
  CustomerAccessTokenResponse,
  CustomerOrdersPage,
  CustomerProfileResponse,
  RegisterCustomerRequest,
  SessionResponse,
  UpdateCustomerProfileRequest,
} from '@nuvora/contracts';
import { buildApiUrl, httpRequest } from '@/services/api/http';
import { applyCustomerGrant, customerAuthorizedRequest, updateCustomerProfile } from './session/customer-session-store';

/** Endpoints of the storefront customer API. Signed-in calls go through customerAuthorizedRequest. */

export const registerCustomer = (input: RegisterCustomerRequest): Promise<CheckYourEmailResponse> =>
  httpRequest('/customer/auth/register', { method: 'POST', body: input });

export const resendVerification = (email: string): Promise<CheckYourEmailResponse> =>
  httpRequest('/customer/auth/verify-email/resend', { method: 'POST', body: { email } });

/** Confirms the address with the link and the password chosen at sign-up, and signs the customer in. */
export const verifyEmail = async (token: string, password: string): Promise<CustomerProfileResponse> =>
  applyCustomerGrant(
    await httpRequest<CustomerAccessTokenResponse>('/customer/auth/verify-email', {
      method: 'POST',
      body: { token, password },
      withCredentials: true,
    }),
  );

export const requestPasswordReset = (email: string): Promise<CheckYourEmailResponse> =>
  httpRequest('/customer/auth/password/forgot', { method: 'POST', body: { email } });

export const resetPassword = (token: string, newPassword: string): Promise<void> =>
  httpRequest('/customer/auth/password/reset', { method: 'POST', body: { token, newPassword } });

export const confirmEmailChange = (token: string): Promise<void> =>
  httpRequest('/customer/auth/email/confirm', { method: 'POST', body: { token } });

/** Full-page navigation: Google sign-in is a redirect flow handled by the API. */
export const googleSignInUrl = (locale: string): string => buildApiUrl('/customer/auth/google/start', { locale });

export const fetchProfile = (): Promise<CustomerProfileResponse> => customerAuthorizedRequest('/customer/me');

export const saveProfile = async (input: UpdateCustomerProfileRequest): Promise<CustomerProfileResponse> => {
  const profile = await customerAuthorizedRequest<CustomerProfileResponse>('/customer/me', { method: 'PATCH', body: input });
  updateCustomerProfile(profile);
  return profile;
};

export const completeOnboarding = async (input: { acceptTerms: true; termsVersion: string; marketingOptIn: boolean }) => {
  const profile = await customerAuthorizedRequest<CustomerProfileResponse>('/customer/me/onboarding', { method: 'POST', body: input });
  updateCustomerProfile(profile);
  return profile;
};

export const setMarketingConsent = (granted: boolean): Promise<void> =>
  customerAuthorizedRequest('/customer/me/consents/marketing-email', { method: 'PUT', body: { granted } });

export const changePassword = (currentPassword: string, newPassword: string): Promise<void> =>
  customerAuthorizedRequest('/customer/me/password', { method: 'PATCH', body: { currentPassword, newPassword } });

export const requestEmailChange = (newEmail: string, password: string): Promise<CheckYourEmailResponse> =>
  customerAuthorizedRequest('/customer/me/email', { method: 'POST', body: { newEmail, password } });

export const listAddresses = (): Promise<AccountAddressResponse[]> => customerAuthorizedRequest('/customer/me/addresses');

export const addAddress = (input: AccountAddressRequest): Promise<AccountAddressResponse> =>
  customerAuthorizedRequest('/customer/me/addresses', { method: 'POST', body: input });

export const updateAddress = (id: string, input: Partial<AccountAddressRequest>): Promise<AccountAddressResponse> =>
  customerAuthorizedRequest(`/customer/me/addresses/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });

export const deleteAddress = (id: string): Promise<void> =>
  customerAuthorizedRequest(`/customer/me/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const listOrders = (page: number): Promise<CustomerOrdersPage> => customerAuthorizedRequest('/customer/me/orders', { query: { page } });

export const listSessions = (): Promise<SessionResponse[]> => customerAuthorizedRequest('/customer/me/sessions');

export const revokeSession = (id: string): Promise<void> =>
  customerAuthorizedRequest(`/customer/me/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const signOutEverywhere = (): Promise<void> => customerAuthorizedRequest('/customer/auth/logout-all', { method: 'POST' });

export const deleteAccount = (password: string | undefined): Promise<void> =>
  customerAuthorizedRequest('/customer/me', { method: 'DELETE', body: password ? { password } : {} });
