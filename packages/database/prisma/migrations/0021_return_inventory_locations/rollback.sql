-- Manual rollback for 0021. Then delete its row from _prisma_migrations.
-- Only removes the locations if nothing references them yet.
DELETE FROM "inventory_locations" l
 WHERE l."code" IN ('DAMAGED', 'RETURNS_QC')
   AND NOT EXISTS (SELECT 1 FROM "inventory_items" i WHERE i."location_id" = l."id")
   AND NOT EXISTS (SELECT 1 FROM "stock_movements" m WHERE m."location_id" = l."id");
