-- Manual rollback for 0017. Then delete its row from _prisma_migrations.
DROP TABLE IF EXISTS "cloudinary_uploads";
ALTER TABLE "product_media" DROP COLUMN IF EXISTS "duration_seconds";
ALTER TABLE "product_media" DROP COLUMN IF EXISTS "format";
