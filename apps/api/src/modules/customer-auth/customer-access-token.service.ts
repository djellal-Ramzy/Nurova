import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthSettings } from '../../common/security/auth-settings.js';

const CUSTOMER_TOKEN_TYPE = 'customer_access';
const ALGORITHM = 'HS256';

export type CustomerAccessTokenClaims = {
  /** Customer account id. */
  sub: string;
  /** Customer session id: the token dies with its session. */
  sid: string;
  typ: typeof CUSTOMER_TOKEN_TYPE;
};

const isCustomerClaims = (value: unknown): value is CustomerAccessTokenClaims => {
  if (typeof value !== 'object' || value === null) return false;
  const claims = value as Record<string, unknown>; // narrowed to an object above
  return typeof claims.sub === 'string' && typeof claims.sid === 'string' && claims.typ === CUSTOMER_TOKEN_TYPE;
};

/**
 * Customer access tokens. Same signing key and issuer as staff tokens, but a
 * different audience (CUSTOMER_JWT_AUDIENCE) and type: the staff verifier
 * rejects these, this verifier rejects staff tokens.
 */
@Injectable()
export class CustomerAccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly settings: AuthSettings,
  ) {}

  async sign(accountId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync(
      { sid: sessionId, typ: CUSTOMER_TOKEN_TYPE },
      {
        subject: accountId,
        secret: this.settings.accessTokenSecret,
        algorithm: ALGORITHM,
        expiresIn: this.settings.accessTokenTtlSeconds,
        issuer: this.settings.issuer,
        audience: this.settings.customerAudience,
      },
    );
  }

  /** Null for any invalid, expired or foreign token — never throws. */
  async verify(token: string): Promise<CustomerAccessTokenClaims | null> {
    try {
      const claims: unknown = await this.jwt.verifyAsync(token, {
        secret: this.settings.accessTokenSecret,
        algorithms: [ALGORITHM],
        issuer: this.settings.issuer,
        audience: this.settings.customerAudience,
      });
      return isCustomerClaims(claims) ? claims : null;
    } catch {
      return null;
    }
  }
}
