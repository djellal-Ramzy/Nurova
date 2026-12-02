-- Single-use tokens sent by e-mail (verification, password reset, e-mail
-- change). Only the SHA-256 hash is stored. Subject: a customer account, or a
-- staff user (the owner resetting their own password), exactly one of the two.

CREATE TABLE "account_tokens" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "purpose" TEXT NOT NULL,
    "customer_account_id" UUID,
    "user_id" UUID,
    "token_hash" TEXT NOT NULL,
    "new_email" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "account_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_tokens_purpose_check" CHECK (purpose IN ('verify_email', 'reset_password', 'change_email')),
    CONSTRAINT "account_tokens_one_subject_check" CHECK (num_nonnulls("customer_account_id", "user_id") = 1)
);

CREATE UNIQUE INDEX "account_tokens_token_hash_key" ON "account_tokens"("token_hash");
CREATE INDEX "account_tokens_customer_account_id_purpose_idx" ON "account_tokens"("customer_account_id", "purpose");
CREATE INDEX "account_tokens_user_id_purpose_idx" ON "account_tokens"("user_id", "purpose");
CREATE INDEX "account_tokens_expires_at_idx" ON "account_tokens"("expires_at");
ALTER TABLE "account_tokens" ADD CONSTRAINT "account_tokens_customer_account_id_fkey"
  FOREIGN KEY ("customer_account_id") REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "account_tokens" ADD CONSTRAINT "account_tokens_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
