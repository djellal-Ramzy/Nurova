/**
 * Production-safe database deploy: applies pending migrations as the table
 * owner, then (re)applies the app role's grants. Never resets data. Any
 * failure, including the grants, exits non-zero: a deploy that migrated but
 * did not re-grant would leave new append-only tables writable.
 *
 *   DATABASE_MIGRATION_URL  owner connection (falls back to DATABASE_URL)
 *   APP_DB_ROLE             role the API connects as (default nuvora_app)
 *   APP_DB_PASSWORD         sets its password; required only the first time,
 *                           when the role is created. Sent as a SCRAM verifier.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { provisionAppRole } from '../src/provision-app-role.js';

// Variables already set in the environment take precedence over the file.
const rootEnvFile = resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnvFile)) process.loadEnvFile(rootEnvFile);

const ownerUrl = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
if (!ownerUrl) throw new Error('Set DATABASE_MIGRATION_URL (or DATABASE_URL) to the table owner connection.');

execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], {
  cwd: resolve(import.meta.dirname, '..'),
  env: { ...process.env, DATABASE_URL: ownerUrl },
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
try {
  const result = await provisionAppRole(owner, {
    role: process.env.APP_DB_ROLE,
    password: process.env.APP_DB_PASSWORD || undefined,
  });
  console.log(`App role "${result.role}" ${result.created ? 'created' : 'updated'}; grants applied.`);
} catch (error: unknown) {
  console.error('Migrations applied, but the app role grants were NOT:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await owner.$disconnect();
}
