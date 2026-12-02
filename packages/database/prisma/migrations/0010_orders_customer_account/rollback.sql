-- Manual rollback for 0010. Then delete the 0010 row from _prisma_migrations.
DROP INDEX IF EXISTS "orders_customer_account_id_created_at_idx";
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_customer_account_id_fkey";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "customer_account_id";
