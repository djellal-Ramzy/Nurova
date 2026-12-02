import { PrismaClient } from '@nuvora/database';
import { resolveTestDatabaseUrl } from './test-database-url.js';

let ownerClient: PrismaClient | undefined;

/**
 * Connection as the table owner, for test housekeeping only (resetting data,
 * proving what even the owner cannot do). The API under test never uses it.
 */
export const ownerPrisma = (): PrismaClient => {
  const url = process.env.TEST_OWNER_DATABASE_URL ?? resolveTestDatabaseUrl();
  ownerClient ??= new PrismaClient({ datasources: { db: { url } } });
  return ownerClient;
};

/** Called after each test file (setup-env.ts): no pool left open per worker. */
export const disconnectOwnerPrisma = async (): Promise<void> => {
  await ownerClient?.$disconnect();
  ownerClient = undefined;
};
