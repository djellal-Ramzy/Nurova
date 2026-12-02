-- 0005 — Session bookkeeping
-- Additive only: two nullable columns (existing sessions keep NULL) and one index.

ALTER TABLE "sessions" ADD COLUMN     "last_used_at" TIMESTAMP(3),
ADD COLUMN     "revoked_reason" TEXT;

-- Lets the maintenance purge find long-revoked sessions without a full scan.
-- Plain CREATE INDEX: the table is small; on a large table use CONCURRENTLY
-- in a separate migration.
CREATE INDEX "sessions_revoked_at_idx" ON "sessions"("revoked_at");
