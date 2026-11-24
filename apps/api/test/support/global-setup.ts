import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient, provisionAppRole } from '@nuvora/database';
import { resolveTestDatabaseUrl, TEST_APP_PASSWORD, TEST_APP_ROLE } from './test-database-url.js';

const DATABASE_PACKAGE_DIR = resolve(
  import.meta.dirname,
  '../../../../packages/database',
);

/**
 * Once per run: brings the test database to the current migration level as
 * the owner, then provisions the least-privileged role the API runs as —
 * exactly what `pnpm db:deploy` does in production.
 */
export default async function setup(): Promise<void> {
  const ownerUrl = resolveTestDatabaseUrl();
  execFileSync(
    'pnpm',
    ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'],
    {
      cwd: DATABASE_PACKAGE_DIR,
      env: { ...process.env, DATABASE_URL: ownerUrl },
      stdio: 'inherit',
      shell: process.platform === 'win32',
    },
  );
  const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
  try {
    await provisionAppRole(owner, { role: TEST_APP_ROLE, password: TEST_APP_PASSWORD });
  } finally {
    await owner.$disconnect();
  }
}
