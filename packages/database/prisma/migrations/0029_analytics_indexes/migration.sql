-- Phase 5: the dashboard and reports filter orders and shipments by the date
-- each event happened (delivered, confirmed, shipped). Partial indexes: only
-- rows where the event happened are indexed. Additive.
CREATE INDEX IF NOT EXISTS "orders_delivered_at_idx" ON "orders" ("delivered_at") WHERE "delivered_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "orders_confirmed_at_idx" ON "orders" ("confirmed_at") WHERE "confirmed_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "orders_shipped_at_idx" ON "orders" ("shipped_at") WHERE "shipped_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "shipments_delivered_at_idx" ON "shipments" ("delivered_at") WHERE "delivered_at" IS NOT NULL;
