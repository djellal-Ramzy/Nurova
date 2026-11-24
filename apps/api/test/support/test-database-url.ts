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
  if (!explicit) url.pathname = `${url.pathname}${TEST_DATABASE_SUFFIX}`;
  if (!url.pathname.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `Refusing to run e2e tests against "${url.pathname}": name must end with ${TEST_DATABASE_SUFFIX}`,
    );
  }
  return url.toString();
};
