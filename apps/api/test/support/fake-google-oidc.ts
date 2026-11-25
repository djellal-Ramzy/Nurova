import { GoogleOidc, type GoogleProfile } from '../../src/modules/google/google-oidc.js';

/**
 * Test double for Google: the test decides which profile a given
 * authorization code yields. Like Google, a code works once.
 */
export class FakeGoogleOidc extends GoogleOidc {
  readonly enabled = true;
  private readonly profiles = new Map<string, GoogleProfile>();
  lastAuthorization: { state: string; nonce: string; codeChallenge: string; redirectUri: string } | undefined;

  willReturn(code: string, profile: GoogleProfile): void {
    this.profiles.set(code, profile);
  }

  authorizationUrl(input: { redirectUri: string; state: string; nonce: string; codeChallenge: string }): string {
    this.lastAuthorization = input;
    const url = new URL('https://accounts.google.test/o/oauth2/v2/auth');
    url.searchParams.set('state', input.state);
    url.searchParams.set('redirect_uri', input.redirectUri);
    return url.toString();
  }

  async exchange(input: { callbackUrl: URL; codeVerifier: string; nonce: string; state: string }): Promise<GoogleProfile> {
    const code = input.callbackUrl.searchParams.get('code') ?? '';
    const profile = this.profiles.get(code);
    if (!profile) throw new Error('invalid_grant');
    this.profiles.delete(code);
    return profile;
  }
}
