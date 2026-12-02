-- Merchant-defined product type ("T-shirt", "Smartphone"), filterable.
-- product_type keeps its internal meaning (standard | bundle).
ALTER TABLE "products" ADD COLUMN "type_name" TEXT;
CREATE INDEX "products_type_name_idx" ON "products"("type_name");
