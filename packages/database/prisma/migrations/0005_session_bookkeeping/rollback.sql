-- Manual rollback of 0005 (not run by Prisma).
DROP INDEX IF EXISTS "sessions_revoked_at_idx";
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "revoked_reason", DROP COLUMN IF EXISTS "last_used_at";
DELETE FROM _prisma_migrations WHERE migration_name = '0005_session_bookkeeping';
