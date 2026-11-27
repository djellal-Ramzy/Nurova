-- Manual rollback for 0023. Then delete its row from _prisma_migrations.
-- Drops what this migration added (its data is lost) and restores the
-- previous unique indexes, defaults and NOT NULL. Restoring NOT NULL on
-- delivery_provider_accounts.credential_id fails if manual connections exist:
-- remove them first.

ALTER TABLE "webhook_events" DROP CONSTRAINT IF EXISTS "webhook_events_account_id_fkey";
DROP INDEX IF EXISTS "webhook_events_account_id_idx";
ALTER TABLE "webhook_events" DROP COLUMN IF EXISTS "account_id";

DROP INDEX IF EXISTS "shipments_next_poll_at_idx";
DROP INDEX IF EXISTS "shipments_one_live_delivery_per_order";
ALTER TABLE "shipments"
  DROP CONSTRAINT IF EXISTS "shipments_weight_source_check",
  DROP CONSTRAINT IF EXISTS "shipments_created_via_check",
  DROP CONSTRAINT IF EXISTS "shipments_delivery_mode_check",
  DROP CONSTRAINT IF EXISTS "shipments_kind_check",
  DROP CONSTRAINT IF EXISTS "shipments_status_check";
ALTER TABLE "shipments"
  DROP COLUMN IF EXISTS "last_event_at",
  DROP COLUMN IF EXISTS "next_poll_at",
  DROP COLUMN IF EXISTS "request_snapshot",
  DROP COLUMN IF EXISTS "fee_snapshot",
  DROP COLUMN IF EXISTS "weight_source",
  DROP COLUMN IF EXISTS "created_via",
  DROP COLUMN IF EXISTS "tracking_url",
  DROP COLUMN IF EXISTS "carrier_name",
  ALTER COLUMN "status" SET DEFAULT 'draft';

DROP INDEX IF EXISTS "shipping_rates_sync_run_id_idx";
ALTER TABLE "shipping_rates"
  DROP CONSTRAINT IF EXISTS "shipping_rates_delivery_mode_check",
  DROP CONSTRAINT IF EXISTS "shipping_rates_source_check",
  DROP CONSTRAINT IF EXISTS "shipping_rates_sync_run_id_fkey";
ALTER TABLE "shipping_rates" DROP COLUMN IF EXISTS "sync_run_id", DROP COLUMN IF EXISTS "stale_after";

DROP INDEX IF EXISTS "stop_desks_sync_run_id_idx";
DROP INDEX IF EXISTS "stop_desks_account_id_idx";
DROP INDEX IF EXISTS "stop_desks_scope_unique";
ALTER TABLE "stop_desks"
  DROP CONSTRAINT IF EXISTS "stop_desks_source_check",
  DROP CONSTRAINT IF EXISTS "stop_desks_sync_run_id_fkey",
  DROP CONSTRAINT IF EXISTS "stop_desks_account_id_fkey";
ALTER TABLE "stop_desks" DROP COLUMN IF EXISTS "sync_run_id", DROP COLUMN IF EXISTS "source", DROP COLUMN IF EXISTS "account_id";
CREATE UNIQUE INDEX IF NOT EXISTS "stop_desks_provider_id_external_id_key" ON "stop_desks"("provider_id", "external_id");

DROP INDEX IF EXISTS "provider_location_mappings_sync_run_id_idx";
DROP INDEX IF EXISTS "provider_location_mappings_confirmed_by_id_idx";
DROP INDEX IF EXISTS "provider_location_mappings_account_id_idx";
DROP INDEX IF EXISTS "provider_location_mappings_scope_unique";
ALTER TABLE "provider_location_mappings"
  DROP CONSTRAINT IF EXISTS "provider_location_mappings_source_check",
  DROP CONSTRAINT IF EXISTS "provider_location_mappings_match_method_check",
  DROP CONSTRAINT IF EXISTS "provider_location_mappings_status_check",
  DROP CONSTRAINT IF EXISTS "provider_location_mappings_sync_run_id_fkey",
  DROP CONSTRAINT IF EXISTS "provider_location_mappings_confirmed_by_id_fkey",
  DROP CONSTRAINT IF EXISTS "provider_location_mappings_account_id_fkey";
ALTER TABLE "provider_location_mappings"
  DROP COLUMN IF EXISTS "sync_run_id",
  DROP COLUMN IF EXISTS "confirmed_by_id",
  DROP COLUMN IF EXISTS "supports_stop_desk",
  DROP COLUMN IF EXISTS "supports_home",
  DROP COLUMN IF EXISTS "is_deliverable",
  DROP COLUMN IF EXISTS "source",
  DROP COLUMN IF EXISTS "match_method",
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "account_id";
CREATE UNIQUE INDEX IF NOT EXISTS "provider_location_mappings_scope_unique"
  ON "provider_location_mappings" ("provider_id", "wilaya_id", "commune_id") NULLS NOT DISTINCT;

DROP INDEX IF EXISTS "delivery_provider_accounts_webhook_token_hash_key";
DROP INDEX IF EXISTS "delivery_provider_accounts_single_default";
ALTER TABLE "delivery_provider_accounts"
  DROP CONSTRAINT IF EXISTS "delivery_provider_accounts_api_credential_check",
  DROP CONSTRAINT IF EXISTS "delivery_provider_accounts_enabled_modes_check",
  DROP CONSTRAINT IF EXISTS "delivery_provider_accounts_status_check",
  DROP CONSTRAINT IF EXISTS "delivery_provider_accounts_connection_mode_check";
ALTER TABLE "delivery_provider_accounts"
  DROP COLUMN IF EXISTS "webhook_token_hash",
  DROP COLUMN IF EXISTS "disconnected_at",
  DROP COLUMN IF EXISTS "last_error",
  DROP COLUMN IF EXISTS "last_tested_at",
  DROP COLUMN IF EXISTS "capabilities_snapshot",
  DROP COLUMN IF EXISTS "settings",
  DROP COLUMN IF EXISTS "enabled_modes",
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "connection_mode",
  ALTER COLUMN "credential_id" SET NOT NULL;

DROP TABLE IF EXISTS "shipping_sync_runs";

ALTER TABLE "delivery_providers"
  DROP CONSTRAINT IF EXISTS "delivery_providers_catalogue_status_check",
  DROP CONSTRAINT IF EXISTS "delivery_providers_integration_mode_check";
ALTER TABLE "delivery_providers"
  DROP COLUMN IF EXISTS "adapter_version",
  DROP COLUMN IF EXISTS "docs_reviewed_at",
  DROP COLUMN IF EXISTS "is_supported",
  DROP COLUMN IF EXISTS "tracking_url_template",
  DROP COLUMN IF EXISTS "website",
  DROP COLUMN IF EXISTS "catalogue_status",
  DROP COLUMN IF EXISTS "integration_mode";
