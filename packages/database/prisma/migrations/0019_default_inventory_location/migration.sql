-- Data: the default sellable stock location every variant's stock lives in
-- until multi-location stock exists. Idempotent; never overwrites an existing one.
INSERT INTO "inventory_locations" ("code", "name", "kind", "is_default", "is_active")
SELECT 'MAIN', 'Main stock', 'sellable', true, true
WHERE NOT EXISTS (SELECT 1 FROM "inventory_locations" WHERE "code" = 'MAIN');
