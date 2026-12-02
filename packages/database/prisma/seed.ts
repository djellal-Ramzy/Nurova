/**
 * NUVORA seed — roles, permissions and the first owner account.
 *
 * Idempotent: safe to run on every deploy. The owner account is created only
 * when no owner exists, from OWNER_EMAIL / OWNER_FULL_NAME / OWNER_PASSWORD.
 * Those variables should be removed from the environment once the owner has
 * signed in and changed the password.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from '@node-rs/argon2';
import {
  DEFAULT_PASSWORD_POLICY,
  describePasswordViolation,
  normalizeEmail,
  validatePassword,
  type PasswordPolicy,
} from '@nuvora/validation';
import { PrismaClient } from '@prisma/client';
import { bootstrapOwner, hasActiveOwner, seedAccessControl } from '../src/access-control-seed.js';
import { ARGON2ID_PARAMS } from '../src/password-hash-params.js';

const rootEnvFile = resolve(import.meta.dirname, '../../../.env');
if (!process.env.DATABASE_URL && existsSync(rootEnvFile)) process.loadEnvFile(rootEnvFile);

const readPolicy = (): PasswordPolicy => ({
  minLength: Number(process.env.PASSWORD_MIN_LENGTH ?? DEFAULT_PASSWORD_POLICY.minLength),
  maxLength: DEFAULT_PASSWORD_POLICY.maxLength,
  minCharacterClasses: Number(
    process.env.PASSWORD_MIN_CHAR_CLASSES ?? DEFAULT_PASSWORD_POLICY.minCharacterClasses,
  ),
});

const isProduction = (): boolean => process.env.NODE_ENV === 'production';

const seedOwner = async (prisma: PrismaClient): Promise<void> => {
  if (await hasActiveOwner(prisma)) {
    console.log('Owner account already exists — left untouched.');
    return;
  }

  const email = process.env.OWNER_EMAIL;
  const fullName = process.env.OWNER_FULL_NAME;
  const password = process.env.OWNER_PASSWORD;
  if (!email || !fullName || !password) {
    const message =
      'No owner account exists. Set OWNER_EMAIL, OWNER_FULL_NAME and OWNER_PASSWORD and re-run the seed.';
    if (isProduction()) throw new Error(message);
    console.warn(message);
    return;
  }

  const policy = readPolicy();
  const normalizedEmail = normalizeEmail(email);
  const violations = validatePassword(password, policy, { email: normalizedEmail, fullName });
  if (violations.length) {
    throw new Error(
      `OWNER_PASSWORD rejected: ${violations.map((violation) => describePasswordViolation(violation, policy)).join(' ')}`,
    );
  }

  const result = await bootstrapOwner(prisma, {
    email: normalizedEmail,
    fullName: fullName.trim(),
    passwordHash: await hash(password, ARGON2ID_PARAMS),
  });
  const outcomes: Record<typeof result.status, string> = {
    created: `Owner account created for ${normalizedEmail}.`,
    owner_exists: 'Owner account already exists — left untouched.',
    email_taken: `A user with ${normalizedEmail} already exists; it was NOT promoted. Promote it manually or pick another OWNER_EMAIL.`,
  };
  console.log(outcomes[result.status]);
};

const main = async (): Promise<void> => {
  const prisma = new PrismaClient();
  try {
    const result = await seedAccessControl(prisma);
    console.log(
      `Access control: ${result.createdPermissions.length} permission(s) created, ` +
        `${result.createdRoles.length} role(s) created, ${result.grantedPairs} grant(s) added.`,
    );
    await seedOwner(prisma);
    console.log('Database seed complete.');
  } finally {
    await prisma.$disconnect();
  }
};

try {
  await main();
} catch (error: unknown) {
  console.error('Seeding failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
