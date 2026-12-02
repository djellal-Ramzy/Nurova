-- Manual rollback for 0011. Then delete the 0011 row from _prisma_migrations.
ALTER TABLE "account_tokens" DROP COLUMN IF EXISTS "pending_registration";
