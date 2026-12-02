-- Manual rollback for 0022. Then delete its row from _prisma_migrations.
-- Drops the columns this migration added (their data is lost) and restores
-- the previous defaults.
DROP TABLE IF EXISTS "order_lookup_attempts";

ALTER TABLE "order_status_history"
  DROP CONSTRAINT IF EXISTS "order_status_history_field_check",
  DROP CONSTRAINT IF EXISTS "order_status_history_source_check",
  DROP CONSTRAINT IF EXISTS "order_status_history_customer_account_id_fkey";
DROP INDEX IF EXISTS "order_status_history_customer_account_id_idx";
ALTER TABLE "order_status_history"
  DROP COLUMN IF EXISTS "request_id",
  DROP COLUMN IF EXISTS "metadata",
  DROP COLUMN IF EXISTS "reason_code",
  DROP COLUMN IF EXISTS "customer_account_id",
  ALTER COLUMN "source" SET DEFAULT 'admin';

ALTER TABLE "order_items" DROP COLUMN IF EXISTS "weight_is_default";

ALTER TABLE "orders"
  DROP CONSTRAINT IF EXISTS "orders_cod_lte_total",
  DROP CONSTRAINT IF EXISTS "orders_version_non_negative",
  DROP CONSTRAINT IF EXISTS "orders_confirmation_method_check",
  DROP CONSTRAINT IF EXISTS "orders_source_check",
  DROP CONSTRAINT IF EXISTS "orders_payment_status_check",
  DROP CONSTRAINT IF EXISTS "orders_confirmation_status_check",
  DROP CONSTRAINT IF EXISTS "orders_status_check",
  DROP CONSTRAINT IF EXISTS "orders_shipping_account_id_fkey",
  DROP CONSTRAINT IF EXISTS "orders_shipping_provider_id_fkey",
  DROP CONSTRAINT IF EXISTS "orders_cart_id_fkey";
DROP INDEX IF EXISTS "orders_shipping_account_id_idx";
DROP INDEX IF EXISTS "orders_shipping_provider_id_idx";
DROP INDEX IF EXISTS "orders_cart_id_idx";
DROP INDEX IF EXISTS "orders_access_token_hash_key";
ALTER TABLE "orders"
  DROP COLUMN IF EXISTS "shipping_quote",
  DROP COLUMN IF EXISTS "shipping_account_id",
  DROP COLUMN IF EXISTS "shipping_provider_id",
  DROP COLUMN IF EXISTS "ip_hash",
  DROP COLUMN IF EXISTS "returned_at",
  DROP COLUMN IF EXISTS "shipped_at",
  DROP COLUMN IF EXISTS "phone_verified_at",
  DROP COLUMN IF EXISTS "confirmation_method",
  DROP COLUMN IF EXISTS "hold_reason",
  DROP COLUMN IF EXISTS "risk_score",
  DROP COLUMN IF EXISTS "access_token_hash",
  DROP COLUMN IF EXISTS "cart_id",
  DROP COLUMN IF EXISTS "source",
  DROP COLUMN IF EXISTS "version",
  ALTER COLUMN "status" SET DEFAULT 'pending';
