import type { Request } from 'express';

/**
 * The customer calling a @CustomerAuthenticated() route, rebuilt from the
 * database on every request (live session, active, verified account).
 * Never shares a field or a request property with AuthenticatedUser.
 */
export type AuthenticatedCustomer = {
  readonly id: string;
  readonly email: string;
  readonly sessionId: string;
  /** False until a first Google sign-up completed the welcome screen. */
  readonly onboardingComplete: boolean;
};

export type CustomerRequest = Request & { customer?: AuthenticatedCustomer };
