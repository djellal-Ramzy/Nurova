-- 0022 — Order lifecycle (phase 4): status vocabulary, optimistic version,
-- guest access token, risk hold, privacy-safe client hash, shipping quote
-- snapshot, richer status history, tracking lookup attempts.
-- Additive only. No order exists in any environment yet (no endpoint ever
-- created one); constraints are still added NOT VALID and validated
-- separately, so the step is safe on a populated table too.

-- ---------------------------------------------------------------------
-- orders
-- ---------------------------------------------------------------------
ALTER TABLE "orders"
  ALTER COLUMN "status" SET DEFAULT 'awaiting_confirmation',
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'cart',
  ADD COLUMN "cart_id" UUID,
  ADD COLUMN "access_token_hash" TEXT,
  ADD COLUMN "risk_score" INTEGER,
  ADD COLUMN "hold_reason" TEXT,
  ADD COLUMN "confirmation_method" TEXT,
  ADD COLUMN "phone_verified_at" TIMESTAMP(3),
  ADD COLUMN "shipped_at" TIMESTAMP(3),
  ADD COLUMN "returned_at" TIMESTAMP(3),
  -- Keyed HMAC of the client IP (IPv6 by /64), only while privacy.storeIpHash
  -- is on; nulled after privacy.ipHashRetentionDays. The raw ip_address
  -- column is no longer written.
  ADD COLUMN "ip_hash" TEXT,
  ADD COLUMN "shipping_provider_id" UUID,
  ADD COLUMN "shipping_account_id" UUID,
  -- Frozen at checkout: provider, method, fee, cost, weight and its source,
  -- rate id and sync time. Later rate changes never touch the order.
  ADD COLUMN "shipping_quote" JSONB;

CREATE UNIQUE INDEX "orders_access_token_hash_key" ON "orders"("access_token_hash");
CREATE INDEX "orders_cart_id_idx" ON "orders"("cart_id");
CREATE INDEX "orders_shipping_provider_id_idx" ON "orders"("shipping_provider_id");
CREATE INDEX "orders_shipping_account_id_idx" ON "orders"("shipping_account_id");

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "orders_shipping_provider_id_fkey" FOREIGN KEY ("shipping_provider_id") REFERENCES "delivery_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "orders_shipping_account_id_fkey" FOREIGN KEY ("shipping_account_id") REFERENCES "delivery_provider_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "orders_status_check" CHECK ("status" IN (
    'awaiting_confirmation', 'confirmed', 'preparing', 'ready_to_ship', 'shipped',
    'out_for_delivery', 'delivered', 'failed_delivery', 'returning', 'returned', 'cancelled')) NOT VALID,
  ADD CONSTRAINT "orders_confirmation_status_check" CHECK ("confirmation_status" IN (
    'awaiting', 'in_progress', 'callback', 'manual_review', 'confirmed', 'cancelled')) NOT VALID,
  ADD CONSTRAINT "orders_payment_status_check" CHECK ("payment_status" IN (
    'unpaid', 'collected', 'paid', 'failed', 'refunded', 'voided')) NOT VALID,
  ADD CONSTRAINT "orders_source_check" CHECK ("source" IN ('cart', 'buy_now', 'landing', 'staff')) NOT VALID,
  ADD CONSTRAINT "orders_confirmation_method_check" CHECK (
    "confirmation_method" IS NULL OR "confirmation_method" IN ('staff_call', 'phone_code', 'whatsapp', 'auto_policy')) NOT VALID,
  ADD CONSTRAINT "orders_version_non_negative" CHECK ("version" >= 0) NOT VALID,
  ADD CONSTRAINT "orders_cod_lte_total" CHECK ("cod_amount" <= "total") NOT VALID;

ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_cart_id_fkey";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_shipping_provider_id_fkey";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_shipping_account_id_fkey";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_status_check";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_confirmation_status_check";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_payment_status_check";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_source_check";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_confirmation_method_check";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_version_non_negative";
ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_cod_lte_total";

-- ---------------------------------------------------------------------
-- order_items: whether the store default parcel weight was used
-- ---------------------------------------------------------------------
ALTER TABLE "order_items" ADD COLUMN "weight_is_default" BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- order_status_history (stays append-only: triggers from 0002/0003)
-- "source" now names who acted: staff | customer | system | carrier.
-- ---------------------------------------------------------------------
ALTER TABLE "order_status_history"
  ALTER COLUMN "source" SET DEFAULT 'staff',
  ADD COLUMN "customer_account_id" UUID,
  ADD COLUMN "reason_code" TEXT,
  ADD COLUMN "metadata" JSONB,
  ADD COLUMN "request_id" TEXT;

CREATE INDEX "order_status_history_customer_account_id_idx" ON "order_status_history"("customer_account_id");

ALTER TABLE "order_status_history"
  ADD CONSTRAINT "order_status_history_customer_account_id_fkey" FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "order_status_history_source_check" CHECK ("source" IN ('staff', 'customer', 'system', 'carrier')) NOT VALID,
  ADD CONSTRAINT "order_status_history_field_check" CHECK ("field" IN ('status', 'confirmation_status', 'payment_status', 'fulfillment_status')) NOT VALID;

ALTER TABLE "order_status_history" VALIDATE CONSTRAINT "order_status_history_customer_account_id_fkey";
ALTER TABLE "order_status_history" VALIDATE CONSTRAINT "order_status_history_source_check";
ALTER TABLE "order_status_history" VALIDATE CONSTRAINT "order_status_history_field_check";

-- ---------------------------------------------------------------------
-- order_lookup_attempts: tracking brute-force guard shared by every API
-- instance. Hashes only; purged after 7 days.
-- ---------------------------------------------------------------------
CREATE TABLE "order_lookup_attempts" (
  "id" BIGSERIAL NOT NULL,
  "order_number_hash" TEXT NOT NULL,
  "ip_hash" TEXT,
  "success" BOOLEAN NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_lookup_attempts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "order_lookup_attempts_order_number_hash_created_at_idx" ON "order_lookup_attempts"("order_number_hash", "created_at");
CREATE INDEX "order_lookup_attempts_ip_hash_created_at_idx" ON "order_lookup_attempts"("ip_hash", "created_at");
