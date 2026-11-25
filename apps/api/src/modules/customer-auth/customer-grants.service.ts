import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { CustomerAccessTokenResponse } from '@nuvora/contracts';
import { AuthSettings } from '../../common/security/auth-settings.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { IssuedSession } from '../sessions/sessions.service.js';
import { CustomerAccessTokenService } from './customer-access-token.service.js';
import { CUSTOMER_PROFILE_SELECT, toCustomerProfile } from './customer-profile.js';

export type CustomerGrant = {
  body: CustomerAccessTokenResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
};

/** Turns a committed customer session into what the client receives (token body + cookie values). */
@Injectable()
export class CustomerGrantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: CustomerAccessTokenService,
    private readonly settings: AuthSettings,
  ) {}

  async grant(accountId: string, session: IssuedSession): Promise<CustomerGrant> {
    const account = await this.prisma.customerAccount.findFirst({
      where: { id: accountId, deletedAt: null, isActive: true },
      select: CUSTOMER_PROFILE_SELECT,
    });
    if (!account) throw new UnauthorizedException('Invalid or expired session');
    return {
      body: {
        accessToken: await this.tokens.sign(accountId, session.sessionId),
        tokenType: 'Bearer',
        expiresIn: this.settings.accessTokenTtlSeconds,
        customer: toCustomerProfile(account),
      },
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt,
    };
  }
}
