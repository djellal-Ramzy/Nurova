import { hash } from '@node-rs/argon2';
import type { PrismaClient } from '@prisma/client';
import { DEFAULT_PASSWORD_POLICY, describePasswordViolation, normalizeEmail, validatePassword } from '@nuvora/validation';
import { ARGON2ID_PARAMS } from './password-hash-params.js';

const OWNER_ROLE = 'owner';
const TRANSACTION_TIMEOUT_MS = 10_000;

export type OwnerResetResult = { userId: string; revokedSessions: number };

/**
 * Last-resort recovery of an owner account, for someone with access to the
 * server and its owner database connection (`pnpm owner:reset-password`).
 * Sets the password (policy applies), ends every session of that owner and
 * writes a system audit row. Refuses anything that is not a live owner.
 */
export const resetOwnerPassword = async (
  owner: Pick<PrismaClient, '$transaction'>,
  input: { email: string; newPassword: string },
): Promise<OwnerResetResult> => {
  const email = normalizeEmail(input.email);
  return owner.$transaction(
    async (tx) => {
      const user = await tx.user.findFirst({
        where: { email, deletedAt: null, role: { key: OWNER_ROLE } },
        select: { id: true, fullName: true },
      });
      if (!user) throw new Error(`No owner account uses ${email}`);

      const violations = validatePassword(input.newPassword, DEFAULT_PASSWORD_POLICY, { email, fullName: user.fullName });
      if (violations.length) {
        const reasons = violations.map((violation) => describePasswordViolation(violation, DEFAULT_PASSWORD_POLICY));
        throw new Error(`The password policy refuses this password: ${reasons.join('; ')}`);
      }

      await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hash(input.newPassword, ARGON2ID_PARAMS) } });
      const { count } = await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'password_reset' },
      });
      await tx.auditLog.create({
        data: {
          actorId: null,
          actorType: 'system',
          action: 'auth.password_reset',
          entityType: 'user',
          entityId: user.id,
          after: { via: 'owner_reset_command', revokedSessions: count },
          outcome: 'success',
        },
      });
      return { userId: user.id, revokedSessions: count };
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );
};
