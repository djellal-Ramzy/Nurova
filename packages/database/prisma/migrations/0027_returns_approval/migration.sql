-- Phase 4, task F1: returns are inspected, then approved (spec §11).
-- Approval is a separate step with its own permission (inventory.adjust);
-- only then are stock movements written. Additive; CHECKs NOT VALID then VALIDATE.

ALTER TABLE "returns"
  ADD COLUMN "approved_by_id" UUID,
  ADD COLUMN "approved_at" TIMESTAMP(3);

ALTER TABLE "returns"
  ADD CONSTRAINT "returns_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID,
  ADD CONSTRAINT "returns_status_check" CHECK ("status" IN ('announced', 'in_transit', 'received', 'inspected', 'restocked', 'written_off')) NOT VALID,
  ADD CONSTRAINT "returns_kind_check" CHECK ("kind" IN ('refusal', 'customer_return', 'exchange', 'failed_delivery')) NOT VALID,
  -- Approved means inspected first; restocked / written off means approved.
  ADD CONSTRAINT "returns_approval_after_inspection_check" CHECK ("approved_at" IS NULL OR "inspected_at" IS NOT NULL) NOT VALID,
  ADD CONSTRAINT "returns_settled_approved_check" CHECK ("status" NOT IN ('restocked', 'written_off') OR "approved_at" IS NOT NULL) NOT VALID;
ALTER TABLE "returns" VALIDATE CONSTRAINT "returns_approved_by_id_fkey";
ALTER TABLE "returns" VALIDATE CONSTRAINT "returns_status_check";
ALTER TABLE "returns" VALIDATE CONSTRAINT "returns_kind_check";
ALTER TABLE "returns" VALIDATE CONSTRAINT "returns_approval_after_inspection_check";
ALTER TABLE "returns" VALIDATE CONSTRAINT "returns_settled_approved_check";

CREATE INDEX "returns_approved_by_id_idx" ON "returns"("approved_by_id");

ALTER TABLE "return_items"
  ADD CONSTRAINT "return_items_quantity_check" CHECK ("quantity" > 0) NOT VALID,
  ADD CONSTRAINT "return_items_condition_check" CHECK ("condition" IS NULL OR "condition" IN ('sellable', 'damaged', 'missing')) NOT VALID,
  ADD CONSTRAINT "return_items_disposition_check" CHECK ("disposition" IS NULL OR "disposition" IN ('restock', 'damaged_stock', 'write_off')) NOT VALID;
ALTER TABLE "return_items" VALIDATE CONSTRAINT "return_items_quantity_check";
ALTER TABLE "return_items" VALIDATE CONSTRAINT "return_items_condition_check";
ALTER TABLE "return_items" VALIDATE CONSTRAINT "return_items_disposition_check";
