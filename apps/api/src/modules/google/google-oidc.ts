/** What NUVORA keeps from a verified Google ID token. */
export type GoogleProfile = {
  /** Google's stable account id: the only key an identity is matched on. */
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
};

/**
 * Port to Google's OpenID Connect provider. The real adapter is
 * OpenidGoogleOidc; tests use a fake. `enabled` is false when no Google
 * client is configured, and every Google route then answers 404.
 */
export abstract class GoogleOidc {
  abstract readonly enabled: boolean;

  abstract authorizationUrl(input: { redirectUri: string; state: string; nonce: string; codeChallenge: string }): string;

  /**
   * Exchanges the code from the callback URL (PKCE) and verifies the ID token:
   * issuer, audience, expiry, signature, nonce and state. Throws on anything wrong.
   */
  abstract exchange(input: { callbackUrl: URL; codeVerifier: string; nonce: string; state: string }): Promise<GoogleProfile>;
}

/** Used when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set. */
export class DisabledGoogleOidc extends GoogleOidc {
  readonly enabled = false;

  authorizationUrl(): string {
    throw new Error('Google sign-in is not configured');
  }

  async exchange(): Promise<GoogleProfile> {
    throw new Error('Google sign-in is not configured');
  }
}
