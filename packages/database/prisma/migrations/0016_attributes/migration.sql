-- Descriptive attributes (specifications and filters), defined once and
-- offered per category; distinct from the options that generate variants.
CREATE TABLE "attribute_definitions" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "unit" TEXT,
    "filterable" BOOLEAN NOT NULL DEFAULT false,
    "label_ar" TEXT NOT NULL,
    "label_fr" TEXT,
    "label_en" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "attribute_definitions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attribute_definitions_kind_check" CHECK (kind IN ('text', 'number', 'boolean', 'select', 'multiselect'))
);
CREATE UNIQUE INDEX "attribute_definitions_code_key" ON "attribute_definitions"("code");

CREATE TABLE "attribute_options" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "attribute_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label_ar" TEXT NOT NULL,
    "label_fr" TEXT,
    "label_en" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "attribute_options_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "attribute_options_attribute_id_code_key" ON "attribute_options"("attribute_id", "code");
ALTER TABLE "attribute_options" ADD CONSTRAINT "attribute_options_attribute_id_fkey"
  FOREIGN KEY ("attribute_id") REFERENCES "attribute_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "category_attributes" (
    "category_id" UUID NOT NULL,
    "attribute_id" UUID NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "category_attributes_pkey" PRIMARY KEY ("category_id", "attribute_id")
);
CREATE INDEX "category_attributes_attribute_id_idx" ON "category_attributes"("attribute_id");
ALTER TABLE "category_attributes" ADD CONSTRAINT "category_attributes_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_attributes" ADD CONSTRAINT "category_attributes_attribute_id_fkey"
  FOREIGN KEY ("attribute_id") REFERENCES "attribute_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_attribute_values" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "product_id" UUID NOT NULL,
    "attribute_id" UUID NOT NULL,
    "text_ar" TEXT,
    "text_fr" TEXT,
    "text_en" TEXT,
    "number_value" DECIMAL(14,4),
    "boolean_value" BOOLEAN,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "product_attribute_values_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "product_attribute_values_product_id_attribute_id_key" ON "product_attribute_values"("product_id", "attribute_id");
CREATE INDEX "product_attribute_values_attribute_id_idx" ON "product_attribute_values"("attribute_id");
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_attribute_values" ADD CONSTRAINT "product_attribute_values_attribute_id_fkey"
  FOREIGN KEY ("attribute_id") REFERENCES "attribute_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "product_attribute_value_options" (
    "value_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    CONSTRAINT "product_attribute_value_options_pkey" PRIMARY KEY ("value_id", "option_id")
);
CREATE INDEX "product_attribute_value_options_option_id_idx" ON "product_attribute_value_options"("option_id");
ALTER TABLE "product_attribute_value_options" ADD CONSTRAINT "product_attribute_value_options_value_id_fkey"
  FOREIGN KEY ("value_id") REFERENCES "product_attribute_values"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_attribute_value_options" ADD CONSTRAINT "product_attribute_value_options_option_id_fkey"
  FOREIGN KEY ("option_id") REFERENCES "attribute_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
