import { authorizationCodeGrant, buildAuthorizationUrl, Configuration, type ServerMetadata } from 'openid-client';
import { GoogleOidc, type GoogleProfile } from './google-oidc.js';

/**
 * Google's OpenID Connect endpoints as static configuration: booting needs no
 * network call, and the adapter works offline in tests.
 * Source: https://accounts.google.com/.well-known/openid-configuration
 */
const GOOGLE_SERVER: ServerMetadata = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  id_token_signing_alg_values_supported: ['RS256'],
};

const SCOPE = 'openid email profile';

export type GoogleClientConfig = { clientId: string; clientSecret: string };

/** Google sign-in through openid-client: authorization code + PKCE, verified ID token. */
export class OpenidGoogleOidc extends GoogleOidc {
  readonly enabled = true;
  private readonly config: Configuration;

  constructor(client: GoogleClientConfig) {
    super();
    this.config = new Configuration(GOOGLE_SERVER, client.clientId, client.clientSecret);
  }

  authorizationUrl(input: { redirectUri: string; state: string; nonce: string; codeChallenge: string }): string {
    return buildAuthorizationUrl(this.config, {
      redirect_uri: input.redirectUri,
      scope: SCOPE,
      state: input.state,
      nonce: input.nonce,
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
  }

  async exchange(input: { callbackUrl: URL; codeVerifier: string; nonce: string; state: string }): Promise<GoogleProfile> {
    const tokens = await authorizationCodeGrant(this.config, input.callbackUrl, {
      pkceCodeVerifier: input.codeVerifier,
      expectedNonce: input.nonce,
      expectedState: input.state,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims || typeof claims.email !== 'string') throw new Error('Google returned no e-mail address');
    return {
      sub: claims.sub,
      email: claims.email,
      emailVerified: claims.email_verified === true,
      name: typeof claims.name === 'string' ? claims.name : null,
    };
  }
}
