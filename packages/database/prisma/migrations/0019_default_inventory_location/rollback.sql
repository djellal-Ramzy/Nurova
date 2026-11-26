-- Manual rollback for 0019. Then delete its row from _prisma_migrations.
-- Removes the default location only if nothing uses it yet.
DELETE FROM "inventory_locations" l
 WHERE l."code" = 'MAIN'
   AND NOT EXISTS (SELECT 1 FROM "inventory_items" i WHERE i."location_id" = l."id")
   AND NOT EXISTS (SELECT 1 FROM "stock_movements" m WHERE m."location_id" = l."id");
