import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthSettings } from '../../common/security/auth-settings.js';

const ACCESS_TOKEN_TYPE = 'access';
const ALGORITHM = 'HS256';

export type AccessTokenClaims = {
  /** User id. */
  sub: string;
  /** Session id: the token dies with its session (logout, revocation, password change). */
  sid: string;
  typ: typeof ACCESS_TOKEN_TYPE;
};

const isAccessTokenClaims = (value: unknown): value is AccessTokenClaims => {
  if (typeof value !== 'object' || value === null) return false;
  const claims = value as Record<string, unknown>; // narrowed to an object above
  return (
    typeof claims.sub === 'string' &&
    typeof claims.sid === 'string' &&
    claims.typ === ACCESS_TOKEN_TYPE
  );
};

@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly settings: AuthSettings,
  ) {}

  async sign(userId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync(
      { sid: sessionId, typ: ACCESS_TOKEN_TYPE },
      {
        subject: userId,
        secret: this.settings.accessTokenSecret,
        algorithm: ALGORITHM,
        expiresIn: this.settings.accessTokenTtlSeconds,
        issuer: this.settings.issuer,
        audience: this.settings.audience,
      },
    );
  }

  /** Returns null for any invalid, expired or foreign token — never throws. */
  async verify(token: string): Promise<AccessTokenClaims | null> {
    try {
      const claims: unknown = await this.jwt.verifyAsync(token, {
        secret: this.settings.accessTokenSecret,
        algorithms: [ALGORITHM],
        issuer: this.settings.issuer,
        audience: this.settings.audience,
      });
      return isAccessTokenClaims(claims) ? claims : null;
    } catch {
      return null;
    }
  }
}
