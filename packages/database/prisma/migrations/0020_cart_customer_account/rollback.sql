-- Manual rollback for 0020. Then delete its row from _prisma_migrations.
ALTER TABLE "carts" DROP CONSTRAINT IF EXISTS "carts_customer_account_id_fkey";
DROP INDEX IF EXISTS "carts_customer_account_id_idx";
ALTER TABLE "carts" DROP COLUMN IF EXISTS "customer_account_id";
