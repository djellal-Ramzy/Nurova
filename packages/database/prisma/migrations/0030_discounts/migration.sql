-- Discounts module: campaign fields, category-targeted campaigns, and a
-- snapshot of the rules on each order discount. Additive.
ALTER TABLE "discounts"
  ADD COLUMN "title_en" TEXT,
  ADD COLUMN "slug" TEXT,
  ADD COLUMN "banner_public_id" TEXT,
  ADD COLUMN "banner_url" TEXT,
  ADD COLUMN "show_countdown" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "discounts_slug_key" ON "discounts"("slug");

CREATE TABLE "discount_categories" (
    "discount_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    CONSTRAINT "discount_categories_pkey" PRIMARY KEY ("discount_id","category_id")
);

CREATE INDEX "discount_categories_category_id_idx" ON "discount_categories"("category_id");

ALTER TABLE "discount_categories" ADD CONSTRAINT "discount_categories_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "discounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "discount_categories" ADD CONSTRAINT "discount_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "order_discounts"
  ADD COLUMN "value" DECIMAL(12,2),
  ADD COLUMN "max_discount_amount" DECIMAL(12,2),
  ADD COLUMN "min_subtotal" DECIMAL(12,2);
