-- Data: the two non-sellable stock locations returns need (phase 4).
-- Returned goods are restocked only after inspection and approval: sellable
-- ones go back to MAIN, damaged ones to DAMAGED; RETURNS_QC holds what waits
-- for inspection. Idempotent; never overwrites an existing location.
INSERT INTO "inventory_locations" ("code", "name", "kind", "is_default", "is_active")
SELECT 'DAMAGED', 'Damaged goods', 'damaged', false, true
WHERE NOT EXISTS (SELECT 1 FROM "inventory_locations" WHERE "code" = 'DAMAGED');

INSERT INTO "inventory_locations" ("code", "name", "kind", "is_default", "is_active")
SELECT 'RETURNS_QC', 'Returns awaiting inspection', 'returns_qc', false, true
WHERE NOT EXISTS (SELECT 1 FROM "inventory_locations" WHERE "code" = 'RETURNS_QC');
