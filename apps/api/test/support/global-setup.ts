import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { resolveTestDatabaseUrl } from './test-database-url.js';

const DATABASE_PACKAGE_DIR = resolve(
  import.meta.dirname,
  '../../../../packages/database',
);

/** Brings the test database to the current migration level once per run. */
export default function setup(): void {
  const databaseUrl = resolveTestDatabaseUrl();
  execFileSync(
    'pnpm',
    ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'],
    {
      cwd: DATABASE_PACKAGE_DIR,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
      shell: process.platform === 'win32',
    },
  );
}
