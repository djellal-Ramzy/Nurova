-- Manual rollback for 0014. Then delete its row from _prisma_migrations.
ALTER TABLE "product_media" DROP COLUMN IF EXISTS "alt_en";
ALTER TABLE "product_option_values" DROP COLUMN IF EXISTS "value_en";
ALTER TABLE "product_options" DROP COLUMN IF EXISTS "name_en";
