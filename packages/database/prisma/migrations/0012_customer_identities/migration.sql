-- Google accounts linked to customer accounts. Matched by Google's stable
-- subject identifier, never by e-mail address. Customers only: staff sign in
-- with e-mail and password. New table; nothing existing is touched.

CREATE TABLE "customer_identities" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "provider" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "customer_account_id" UUID NOT NULL,
    "email_at_link" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    CONSTRAINT "customer_identities_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_identities_provider_check" CHECK (provider IN ('google'))
);

CREATE UNIQUE INDEX "customer_identities_provider_subject_key" ON "customer_identities"("provider", "subject");
CREATE INDEX "customer_identities_customer_account_id_idx" ON "customer_identities"("customer_account_id");
ALTER TABLE "customer_identities" ADD CONSTRAINT "customer_identities_customer_account_id_fkey"
  FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
