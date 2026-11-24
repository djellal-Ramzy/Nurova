import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT_ENV_FILE = resolve(import.meta.dirname, '../../../../.env');
const TEST_DATABASE_SUFFIX = '_test';

/**
 * Resolves the e2e database: DATABASE_URL_TEST, or DATABASE_URL with the
 * database name suffixed by "_test". Refuses anything that is not clearly a
 * test database, because the suites truncate tables.
 */
export const resolveTestDatabaseUrl = (): string => {
  if (existsSync(ROOT_ENV_FILE)) process.loadEnvFile(ROOT_ENV_FILE);
  const explicit = process.env.DATABASE_URL_TEST;
  const base = process.env.DATABASE_URL;
  if (!explicit && !base)
    throw new Error('Set DATABASE_URL_TEST (or DATABASE_URL) to run e2e tests');

  const url = new URL(explicit ?? base ?? '');
  // Idempotent: setup-env.ts already points DATABASE_URL at the test database.
  if (!explicit && !url.pathname.endsWith(TEST_DATABASE_SUFFIX)) {
    url.pathname = `${url.pathname}${TEST_DATABASE_SUFFIX}`;
  }
  if (!url.pathname.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `Refusing to run e2e tests against "${url.pathname}": name must end with ${TEST_DATABASE_SUFFIX}`,
    );
  }
  return url.toString();
};

/** Least-privileged role the API under test connects as (created by global-setup.ts). */
export const TEST_APP_ROLE = 'nuvora_app_test';
/** Local test credential only; the role exists solely on the developer's test cluster. */
export const TEST_APP_PASSWORD = 'test-app-role-password-0123456789';

/** Same database, as the app role instead of the owner. */
export const appRoleUrl = (ownerUrl: string): string => {
  const url = new URL(ownerUrl);
  url.username = TEST_APP_ROLE;
  url.password = TEST_APP_PASSWORD;
  return url.toString();
};
