-- Manual rollback for 0013. Then delete the 0013 row from _prisma_migrations.
ALTER TABLE "account_tokens" DROP COLUMN IF EXISTS "requested_from";
