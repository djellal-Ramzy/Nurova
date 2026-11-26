-- Manual rollback for 0018. Then delete its row from _prisma_migrations.
DROP INDEX IF EXISTS "product_variants_live_combination_key";
ALTER TABLE "product_variants" DROP COLUMN IF EXISTS "combination_key";
