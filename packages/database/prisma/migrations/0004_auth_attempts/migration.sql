-- 0004 — Sign-in attempts, separated from the audit log
-- New table only: no existing data is touched.

-- CreateTable
CREATE TABLE "auth_attempts" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "identity_key" TEXT NOT NULL,
    "client_key" TEXT NOT NULL,
    "user_id" UUID,
    "outcome" TEXT NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "auth_attempts_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "auth_attempts_identity_key_client_key_created_at_idx" ON "auth_attempts"("identity_key", "client_key", "created_at");
-- CreateIndex
CREATE INDEX "auth_attempts_identity_key_created_at_idx" ON "auth_attempts"("identity_key", "created_at");
-- CreateIndex
CREATE INDEX "auth_attempts_user_id_client_key_created_at_idx" ON "auth_attempts"("user_id", "client_key", "created_at");
-- AddForeignKey
ALTER TABLE "auth_attempts" ADD CONSTRAINT "auth_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity in the database, not only in the code.
ALTER TABLE "auth_attempts" ADD CONSTRAINT "auth_attempts_outcome_check"
  CHECK (outcome IN ('pending', 'failure', 'success', 'blocked'));
