-- Manual rollback of 0003 (not run by Prisma). Drops the new columns: their
-- values are lost, existing audit content is not touched.
DROP TRIGGER IF EXISTS order_status_history_no_truncate ON order_status_history;
DROP TRIGGER IF EXISTS stock_movements_no_truncate ON stock_movements;
DROP TRIGGER IF EXISTS audit_logs_no_truncate ON audit_logs;
DROP INDEX IF EXISTS audit_logs_request_id;
ALTER TABLE "audit_logs" DROP COLUMN IF EXISTS "user_agent",
  DROP COLUMN IF EXISTS "request_id",
  DROP COLUMN IF EXISTS "outcome";
DELETE FROM _prisma_migrations WHERE migration_name = '0003_audit_context_and_truncate_guard';
