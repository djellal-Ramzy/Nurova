-- Manual rollback for 0016. Then delete its row from _prisma_migrations.
DROP TABLE IF EXISTS "product_attribute_value_options";
DROP TABLE IF EXISTS "product_attribute_values";
DROP TABLE IF EXISTS "category_attributes";
DROP TABLE IF EXISTS "attribute_options";
DROP TABLE IF EXISTS "attribute_definitions";
