import { Injectable } from '@nestjs/common';
import { isPermissionKey, OWNER_ROLE_KEY } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { PrismaService } from '../../database/prisma.service.js';

/**
 * Resolves the caller from a session id in a single query (session → user →
 * role → permissions). Runs on every authenticated request, which is what
 * makes revocations and permission changes effective immediately.
 */
@Injectable()
export class AuthenticatedUserLoader {
  constructor(private readonly prisma: PrismaService) {}

  async load(
    sessionId: string,
    userId: string,
  ): Promise<AuthenticatedUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            isActive: true,
            deletedAt: true,
            role: {
              select: {
                id: true,
                key: true,
                name: true,
                permissions: {
                  select: { permission: { select: { key: true } } },
                },
              },
            },
          },
        },
      },
    });

    const usable =
      session &&
      session.userId === userId &&
      !session.revokedAt &&
      session.expiresAt > new Date() &&
      session.user.isActive &&
      !session.user.deletedAt;
    if (!usable) return null;

    const { user } = session;
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      sessionId,
      role: { id: user.role.id, key: user.role.key, name: user.role.name },
      isOwner: user.role.key === OWNER_ROLE_KEY,
      permissions: new Set(
        user.role.permissions
          .map(({ permission }) => permission.key)
          .filter(isPermissionKey),
      ),
    };
  }
}
