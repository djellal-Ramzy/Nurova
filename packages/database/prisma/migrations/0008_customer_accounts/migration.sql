-- Customer accounts (phase 2): a second, separate identity population.
-- An account is a verified e-mail address; it does NOT point at `customers`
-- (keyed by phone): an unverified phone must never reveal that phone's orders.
-- New tables only; nothing existing is touched.

CREATE TABLE "customer_accounts" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "email" TEXT NOT NULL,
    "email_verified_at" TIMESTAMP(3),
    "password_hash" TEXT,
    "full_name" TEXT NOT NULL,
    "phone_e164" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'ar',
    "marketing_email_opt_in" BOOLEAN NOT NULL DEFAULT false,
    "marketing_opt_in_at" TIMESTAMP(3),
    "terms_version" TEXT,
    "terms_accepted_at" TIMESTAMP(3),
    "onboarding_completed_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "customer_accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_accounts_locale_check" CHECK (locale IN ('ar', 'fr', 'en'))
);

-- One live account per address; an anonymised (deleted) account frees it.
CREATE UNIQUE INDEX "customer_accounts_email_live_key" ON "customer_accounts"("email") WHERE "deleted_at" IS NULL;
CREATE INDEX "customer_accounts_email_idx" ON "customer_accounts"("email");
-- Purge of unverified accounts (email_verified_at IS NULL AND created_at < cutoff).
CREATE INDEX "customer_accounts_email_verified_at_created_at_idx" ON "customer_accounts"("email_verified_at", "created_at");

CREATE TABLE "customer_sessions" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "customer_account_id" UUID NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip_address" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" TEXT,
    "last_used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_sessions_refresh_token_hash_key" ON "customer_sessions"("refresh_token_hash");
CREATE INDEX "customer_sessions_customer_account_id_idx" ON "customer_sessions"("customer_account_id");
CREATE INDEX "customer_sessions_expires_at_idx" ON "customer_sessions"("expires_at");
CREATE INDEX "customer_sessions_revoked_at_idx" ON "customer_sessions"("revoked_at");
ALTER TABLE "customer_sessions" ADD CONSTRAINT "customer_sessions_customer_account_id_fkey"
  FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "account_addresses" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "customer_account_id" UUID NOT NULL,
    "wilaya_id" INTEGER NOT NULL,
    "commune_id" INTEGER,
    "address_line" TEXT,
    "landmark" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "account_addresses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "account_addresses_customer_account_id_idx" ON "account_addresses"("customer_account_id");
CREATE INDEX "account_addresses_wilaya_id_idx" ON "account_addresses"("wilaya_id");
CREATE INDEX "account_addresses_commune_id_idx" ON "account_addresses"("commune_id");
-- At most one default address per account.
CREATE UNIQUE INDEX "account_addresses_one_default_key" ON "account_addresses"("customer_account_id") WHERE "is_default";
ALTER TABLE "account_addresses" ADD CONSTRAINT "account_addresses_customer_account_id_fkey"
  FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "account_addresses" ADD CONSTRAINT "account_addresses_wilaya_id_fkey"
  FOREIGN KEY ("wilaya_id") REFERENCES "wilayas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "account_addresses" ADD CONSTRAINT "account_addresses_commune_id_fkey"
  FOREIGN KEY ("commune_id") REFERENCES "communes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Consent history: proof of each opt-in / opt-out and terms acceptance.
-- Append-only like audit_logs: a row trigger refuses UPDATE/DELETE and a
-- statement trigger refuses TRUNCATE (forbid_mutation() exists since 0002).
-- Written only once the e-mail is verified, so unverified accounts can be purged.
CREATE TABLE "account_consents" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "customer_account_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "policy_version" TEXT,
    "source" TEXT NOT NULL,
    "ip_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "account_consents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_consents_kind_check" CHECK (kind IN ('marketing_email', 'terms'))
);

CREATE INDEX "account_consents_customer_account_id_created_at_idx" ON "account_consents"("customer_account_id", "created_at");
ALTER TABLE "account_consents" ADD CONSTRAINT "account_consents_customer_account_id_fkey"
  FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER account_consents_immutable
  BEFORE UPDATE OR DELETE ON account_consents FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER account_consents_no_truncate
  BEFORE TRUNCATE ON account_consents FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
