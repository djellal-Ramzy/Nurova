import { OpenidGoogleOidc } from './openid-google-oidc.js';

describe('OpenidGoogleOidc', () => {
  it('builds an authorization URL for Google with PKCE, nonce and state', () => {
    const google = new OpenidGoogleOidc({ clientId: 'client-123', clientSecret: 'secret' });
    const url = new URL(
      google.authorizationUrl({
        redirectUri: 'http://localhost:3001/api/customer/auth/google/callback',
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge-1',
      }),
    );

    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-123',
      response_type: 'code',
      scope: 'openid email profile',
      redirect_uri: 'http://localhost:3001/api/customer/auth/google/callback',
      state: 'state-1',
      nonce: 'nonce-1',
      code_challenge: 'challenge-1',
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
  });
});
