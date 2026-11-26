-- One live variant per option combination within a product. The key is the
-- sorted option-value ids, joined. Soft-deleted variants (kept for orders)
-- free their combination. Existing rows keep a NULL key (no options yet).
ALTER TABLE "product_variants" ADD COLUMN "combination_key" TEXT;
CREATE UNIQUE INDEX "product_variants_live_combination_key"
  ON "product_variants"("product_id", "combination_key")
  WHERE "deleted_at" IS NULL AND "combination_key" IS NOT NULL;
