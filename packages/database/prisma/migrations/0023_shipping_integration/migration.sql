-- 0023 — Provider-independent shipping (phase 4, spec §5.2 and §8).
-- Provider definitions (delivery_providers, seeded from the code catalogue)
-- stay separate from the owner's connections (delivery_provider_accounts).
-- Data is labelled by source (provider API, provider file, manual) and every
-- synchronisation run is recorded. Additive: no row exists in these tables
-- yet; two unique indexes are widened to include the connection.

-- ---------------------------------------------------------------------
-- delivery_providers: catalogue entries
-- ---------------------------------------------------------------------
ALTER TABLE "delivery_providers"
  ADD COLUMN "integration_mode" TEXT NOT NULL DEFAULT 'direct',
  ADD COLUMN "catalogue_status" TEXT NOT NULL DEFAULT 'listed',
  ADD COLUMN "website" TEXT,
  ADD COLUMN "tracking_url_template" TEXT,
  ADD COLUMN "is_supported" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "docs_reviewed_at" TIMESTAMP(3),
  ADD COLUMN "adapter_version" TEXT;

ALTER TABLE "delivery_providers"
  ADD CONSTRAINT "delivery_providers_integration_mode_check" CHECK ("integration_mode" IN ('direct', 'aggregator', 'manual')) NOT VALID,
  ADD CONSTRAINT "delivery_providers_catalogue_status_check" CHECK ("catalogue_status" IN ('listed', 'docs_pending', 'docs_reviewed', 'adapter_available', 'retired')) NOT VALID;
ALTER TABLE "delivery_providers" VALIDATE CONSTRAINT "delivery_providers_integration_mode_check";
ALTER TABLE "delivery_providers" VALIDATE CONSTRAINT "delivery_providers_catalogue_status_check";

-- ---------------------------------------------------------------------
-- shipping_sync_runs: one row per location / stop desk / rate sync or file import
-- ---------------------------------------------------------------------
CREATE TABLE "shipping_sync_runs" (
  "id" BIGSERIAL NOT NULL,
  "account_id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "trigger" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'running',
  "file_name" TEXT,
  "counts" JSONB,
  "error" TEXT,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMP(3),
  CONSTRAINT "shipping_sync_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shipping_sync_runs_kind_check" CHECK ("kind" IN ('locations', 'stop_desks', 'rates')),
  CONSTRAINT "shipping_sync_runs_trigger_check" CHECK ("trigger" IN ('schedule', 'manual', 'file_import')),
  CONSTRAINT "shipping_sync_runs_status_check" CHECK ("status" IN ('running', 'succeeded', 'partial', 'failed'))
);
CREATE INDEX "shipping_sync_runs_account_id_kind_started_at_idx" ON "shipping_sync_runs"("account_id", "kind", "started_at");

-- ---------------------------------------------------------------------
-- delivery_provider_accounts: the owner's connections
-- ---------------------------------------------------------------------
ALTER TABLE "delivery_provider_accounts"
  ALTER COLUMN "credential_id" DROP NOT NULL,
  -- manual: shipments recorded by staff, no credentials; api: through the provider's adapter.
  ADD COLUMN "connection_mode" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'untested',
  ADD COLUMN "enabled_modes" TEXT[] NOT NULL DEFAULT ARRAY['home', 'stop_desk']::TEXT[],
  ADD COLUMN "settings" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "capabilities_snapshot" JSONB,
  ADD COLUMN "last_tested_at" TIMESTAMP(3),
  ADD COLUMN "last_error" TEXT,
  ADD COLUMN "disconnected_at" TIMESTAMP(3),
  ADD COLUMN "webhook_token_hash" TEXT;

ALTER TABLE "delivery_provider_accounts"
  ADD CONSTRAINT "delivery_provider_accounts_connection_mode_check" CHECK ("connection_mode" IN ('manual', 'api')) NOT VALID,
  ADD CONSTRAINT "delivery_provider_accounts_status_check" CHECK ("status" IN ('untested', 'connected', 'failing', 'disabled', 'disconnected')) NOT VALID,
  ADD CONSTRAINT "delivery_provider_accounts_enabled_modes_check" CHECK ("enabled_modes" <@ ARRAY['home', 'stop_desk']::TEXT[]) NOT VALID,
  -- An API connection holds credentials until it is disconnected (the credential is then destroyed).
  ADD CONSTRAINT "delivery_provider_accounts_api_credential_check" CHECK ("connection_mode" = 'manual' OR "status" = 'disconnected' OR "credential_id" IS NOT NULL) NOT VALID;
ALTER TABLE "delivery_provider_accounts" VALIDATE CONSTRAINT "delivery_provider_accounts_connection_mode_check";
ALTER TABLE "delivery_provider_accounts" VALIDATE CONSTRAINT "delivery_provider_accounts_status_check";
ALTER TABLE "delivery_provider_accounts" VALIDATE CONSTRAINT "delivery_provider_accounts_enabled_modes_check";
ALTER TABLE "delivery_provider_accounts" VALIDATE CONSTRAINT "delivery_provider_accounts_api_credential_check";

-- One default connection for the store (not counting disconnected ones).
CREATE UNIQUE INDEX "delivery_provider_accounts_single_default" ON "delivery_provider_accounts" ("is_default")
  WHERE "is_default" AND "status" <> 'disconnected';
CREATE UNIQUE INDEX "delivery_provider_accounts_webhook_token_hash_key" ON "delivery_provider_accounts"("webhook_token_hash");

-- ---------------------------------------------------------------------
-- provider_location_mappings: provider location ids and coverage, per connection when needed
-- ---------------------------------------------------------------------
ALTER TABLE "provider_location_mappings"
  ADD COLUMN "account_id" UUID,
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'suggested',
  ADD COLUMN "match_method" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "is_deliverable" BOOLEAN,
  ADD COLUMN "supports_home" BOOLEAN,
  ADD COLUMN "supports_stop_desk" BOOLEAN,
  ADD COLUMN "confirmed_by_id" UUID,
  ADD COLUMN "sync_run_id" BIGINT;

ALTER TABLE "provider_location_mappings"
  ADD CONSTRAINT "provider_location_mappings_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "delivery_provider_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "provider_location_mappings_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "provider_location_mappings_sync_run_id_fkey" FOREIGN KEY ("sync_run_id") REFERENCES "shipping_sync_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "provider_location_mappings_status_check" CHECK ("status" IN ('suggested', 'confirmed', 'rejected')) NOT VALID,
  ADD CONSTRAINT "provider_location_mappings_match_method_check" CHECK ("match_method" IN ('code', 'name_suggestion', 'manual')) NOT VALID,
  ADD CONSTRAINT "provider_location_mappings_source_check" CHECK ("source" IN ('provider_api', 'provider_file', 'manual')) NOT VALID;
ALTER TABLE "provider_location_mappings" VALIDATE CONSTRAINT "provider_location_mappings_account_id_fkey";
ALTER TABLE "provider_location_mappings" VALIDATE CONSTRAINT "provider_location_mappings_confirmed_by_id_fkey";
ALTER TABLE "provider_location_mappings" VALIDATE CONSTRAINT "provider_location_mappings_sync_run_id_fkey";
ALTER TABLE "provider_location_mappings" VALIDATE CONSTRAINT "provider_location_mappings_status_check";
ALTER TABLE "provider_location_mappings" VALIDATE CONSTRAINT "provider_location_mappings_match_method_check";
ALTER TABLE "provider_location_mappings" VALIDATE CONSTRAINT "provider_location_mappings_source_check";

DROP INDEX IF EXISTS "provider_location_mappings_scope_unique";
CREATE UNIQUE INDEX "provider_location_mappings_scope_unique"
  ON "provider_location_mappings" ("provider_id", "account_id", "wilaya_id", "commune_id") NULLS NOT DISTINCT;
CREATE INDEX "provider_location_mappings_account_id_idx" ON "provider_location_mappings"("account_id");
CREATE INDEX "provider_location_mappings_confirmed_by_id_idx" ON "provider_location_mappings"("confirmed_by_id");
CREATE INDEX "provider_location_mappings_sync_run_id_idx" ON "provider_location_mappings"("sync_run_id");

-- ---------------------------------------------------------------------
-- stop_desks
-- ---------------------------------------------------------------------
ALTER TABLE "stop_desks"
  ADD COLUMN "account_id" UUID,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "sync_run_id" BIGINT;

ALTER TABLE "stop_desks"
  ADD CONSTRAINT "stop_desks_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "delivery_provider_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "stop_desks_sync_run_id_fkey" FOREIGN KEY ("sync_run_id") REFERENCES "shipping_sync_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "stop_desks_source_check" CHECK ("source" IN ('provider_api', 'provider_file', 'manual')) NOT VALID;
ALTER TABLE "stop_desks" VALIDATE CONSTRAINT "stop_desks_account_id_fkey";
ALTER TABLE "stop_desks" VALIDATE CONSTRAINT "stop_desks_sync_run_id_fkey";
ALTER TABLE "stop_desks" VALIDATE CONSTRAINT "stop_desks_source_check";

DROP INDEX IF EXISTS "stop_desks_provider_id_external_id_key";
CREATE UNIQUE INDEX "stop_desks_scope_unique" ON "stop_desks" ("provider_id", "account_id", "external_id") NULLS NOT DISTINCT;
CREATE INDEX "stop_desks_account_id_idx" ON "stop_desks"("account_id");
CREATE INDEX "stop_desks_sync_run_id_idx" ON "stop_desks"("sync_run_id");

-- ---------------------------------------------------------------------
-- shipping_rates: source and freshness
-- ---------------------------------------------------------------------
ALTER TABLE "shipping_rates"
  ADD COLUMN "stale_after" TIMESTAMP(3),
  ADD COLUMN "sync_run_id" BIGINT;

ALTER TABLE "shipping_rates"
  ADD CONSTRAINT "shipping_rates_sync_run_id_fkey" FOREIGN KEY ("sync_run_id") REFERENCES "shipping_sync_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "shipping_rates_source_check" CHECK ("source" IN ('api_sync', 'provider_file', 'manual')) NOT VALID,
  ADD CONSTRAINT "shipping_rates_delivery_mode_check" CHECK ("delivery_mode" IN ('home', 'stop_desk')) NOT VALID;
ALTER TABLE "shipping_rates" VALIDATE CONSTRAINT "shipping_rates_sync_run_id_fkey";
ALTER TABLE "shipping_rates" VALIDATE CONSTRAINT "shipping_rates_source_check";
ALTER TABLE "shipping_rates" VALIDATE CONSTRAINT "shipping_rates_delivery_mode_check";
CREATE INDEX "shipping_rates_sync_run_id_idx" ON "shipping_rates"("sync_run_id");

-- ---------------------------------------------------------------------
-- shipments: provider-independent lifecycle (spec §8.4)
-- ---------------------------------------------------------------------
ALTER TABLE "shipments"
  ALTER COLUMN "status" SET DEFAULT 'pending_creation',
  ADD COLUMN "carrier_name" TEXT,
  ADD COLUMN "tracking_url" TEXT,
  ADD COLUMN "created_via" TEXT NOT NULL DEFAULT 'api',
  ADD COLUMN "weight_source" TEXT,
  ADD COLUMN "fee_snapshot" DECIMAL(12,2),
  ADD COLUMN "request_snapshot" JSONB,
  ADD COLUMN "next_poll_at" TIMESTAMP(3),
  ADD COLUMN "last_event_at" TIMESTAMP(3);

ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_status_check" CHECK ("status" IN (
    'pending_creation', 'creation_failed', 'creation_unknown', 'created', 'handed_over', 'in_transit',
    'out_for_delivery', 'delivery_failed', 'delivered', 'returning', 'returned_to_sender', 'cancelled')) NOT VALID,
  ADD CONSTRAINT "shipments_kind_check" CHECK ("kind" IN ('delivery', 'exchange', 'reship')) NOT VALID,
  ADD CONSTRAINT "shipments_delivery_mode_check" CHECK ("delivery_mode" IN ('home', 'stop_desk')) NOT VALID,
  ADD CONSTRAINT "shipments_created_via_check" CHECK ("created_via" IN ('api', 'manual')) NOT VALID,
  ADD CONSTRAINT "shipments_weight_source_check" CHECK ("weight_source" IS NULL OR "weight_source" IN ('variants', 'default', 'mixed', 'manual')) NOT VALID;
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_status_check";
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_kind_check";
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_delivery_mode_check";
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_created_via_check";
ALTER TABLE "shipments" VALIDATE CONSTRAINT "shipments_weight_source_check";

-- At most one live delivery shipment per order: a retry can never create a second one.
CREATE UNIQUE INDEX "shipments_one_live_delivery_per_order" ON "shipments" ("order_id")
  WHERE "kind" = 'delivery' AND "status" NOT IN ('creation_failed', 'cancelled', 'returned_to_sender');
CREATE INDEX "shipments_next_poll_at_idx" ON "shipments" ("next_poll_at") WHERE "next_poll_at" IS NOT NULL;

-- ---------------------------------------------------------------------
-- webhook_events: which connection a webhook arrived for
-- ---------------------------------------------------------------------
ALTER TABLE "webhook_events" ADD COLUMN "account_id" UUID;
ALTER TABLE "webhook_events"
  ADD CONSTRAINT "webhook_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "delivery_provider_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
ALTER TABLE "webhook_events" VALIDATE CONSTRAINT "webhook_events_account_id_fkey";
CREATE INDEX "webhook_events_account_id_idx" ON "webhook_events"("account_id");

-- shipping_sync_runs.account_id: added last, once the connections table has its columns.
ALTER TABLE "shipping_sync_runs"
  ADD CONSTRAINT "shipping_sync_runs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "delivery_provider_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
