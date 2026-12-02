-- Manual rollback for 0015. Then delete its row from _prisma_migrations.
DROP INDEX IF EXISTS "products_type_name_idx";
ALTER TABLE "products" DROP COLUMN IF EXISTS "type_name";
