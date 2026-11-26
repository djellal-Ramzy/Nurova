-- English labels where the catalogue only had Arabic and French ones.
-- Product and category texts already use one row per locale.
ALTER TABLE "product_options" ADD COLUMN "name_en" TEXT;
ALTER TABLE "product_option_values" ADD COLUMN "value_en" TEXT;
ALTER TABLE "product_media" ADD COLUMN "alt_en" TEXT;
