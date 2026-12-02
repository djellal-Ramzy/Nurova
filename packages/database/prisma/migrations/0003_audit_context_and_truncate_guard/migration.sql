-- 0003 — Audit context and TRUNCATE guard
-- Additive only: three nullable columns, no rewrite of existing rows.

-- Request context on every audit row (null on rows written before this migration).
ALTER TABLE "audit_logs" ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "request_id" TEXT,
ADD COLUMN     "user_agent" TEXT;

-- Correlating all rows of one HTTP request. Partial: old rows carry no id.
-- Plain CREATE INDEX: the table is small at this stage; on a large table, run
-- it separately with CONCURRENTLY (outside a transaction).
CREATE INDEX audit_logs_request_id ON audit_logs (request_id) WHERE request_id IS NOT NULL;

-- Row-level triggers (migration 0002) do not fire on TRUNCATE. Block it at
-- statement level too, for every append-only table. forbid_mutation() exists
-- since 0002 and reads TG_TABLE_NAME, which statement triggers also provide.
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER stock_movements_no_truncate
  BEFORE TRUNCATE ON stock_movements FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER order_status_history_no_truncate
  BEFORE TRUNCATE ON order_status_history FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
