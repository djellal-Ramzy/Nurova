import { Injectable } from '@nestjs/common';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CustomerAccessTokenService } from './customer-access-token.service.js';

const BEARER_PREFIX = 'Bearer ';

/**
 * The customer behind an Authorization header: a valid customer access
 * token whose session is live and whose account is active, verified and not
 * deleted. Null otherwise; never throws. Used by the customer guard, and by
 * public routes (the cart) that serve signed-in customers differently.
 */
@Injectable()
export class CustomerIdentityService {
  constructor(
    private readonly tokens: CustomerAccessTokenService,
    private readonly prisma: PrismaService,
  ) {}

  async fromAuthorization(header: string | undefined): Promise<AuthenticatedCustomer | null> {
    const token = header?.startsWith(BEARER_PREFIX) ? header.slice(BEARER_PREFIX.length) : null;
    if (!token) return null;
    const claims = await this.tokens.verify(token);
    return claims ? this.load(claims.sid, claims.sub) : null;
  }

  private async load(sessionId: string, accountId: string): Promise<AuthenticatedCustomer | null> {
    const session = await this.prisma.customerSession.findFirst({
      where: {
        id: sessionId,
        customerAccountId: accountId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        customerAccount: { isActive: true, deletedAt: null, emailVerifiedAt: { not: null } },
      },
      select: { customerAccount: { select: { id: true, email: true, onboardingCompletedAt: true } } },
    });
    if (!session) return null;
    const account = session.customerAccount;
    return { id: account.id, email: account.email, sessionId, onboardingComplete: account.onboardingCompletedAt !== null };
  }
}
