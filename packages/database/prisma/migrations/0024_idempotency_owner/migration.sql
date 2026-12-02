-- 0024 — idempotency_keys as the store of @nestjs/idempotency (checkout, B4).
-- Additive: one nullable column. A row is an in-flight lock while "owner"
-- (a per-attempt fencing token) is set, a completed record once it is null.
ALTER TABLE "idempotency_keys" ADD COLUMN "owner" TEXT;

-- The expiry purge and takeovers read by expiry; the index exists (0001).
