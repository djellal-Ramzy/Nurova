-- Manual rollback for 0027. Then delete its row from _prisma_migrations.
-- Drops the approval columns (who approved a return and when); stock movements already written stay.
ALTER TABLE "return_items"
  DROP CONSTRAINT IF EXISTS "return_items_quantity_check",
  DROP CONSTRAINT IF EXISTS "return_items_condition_check",
  DROP CONSTRAINT IF EXISTS "return_items_disposition_check";

DROP INDEX IF EXISTS "returns_approved_by_id_idx";

ALTER TABLE "returns"
  DROP CONSTRAINT IF EXISTS "returns_settled_approved_check",
  DROP CONSTRAINT IF EXISTS "returns_approval_after_inspection_check",
  DROP CONSTRAINT IF EXISTS "returns_kind_check",
  DROP CONSTRAINT IF EXISTS "returns_status_check",
  DROP CONSTRAINT IF EXISTS "returns_approved_by_id_fkey",
  DROP COLUMN IF EXISTS "approved_at",
  DROP COLUMN IF EXISTS "approved_by_id";
