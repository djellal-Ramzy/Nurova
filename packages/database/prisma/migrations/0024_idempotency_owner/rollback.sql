-- Manual rollback for 0024. Then delete its row from _prisma_migrations.
-- In-flight locks lose their owner: run it with checkout stopped.
ALTER TABLE "idempotency_keys" DROP COLUMN IF EXISTS "owner";
