-- Manual rollback for 0029. Then delete its row from _prisma_migrations.
DROP INDEX IF EXISTS "shipments_delivered_at_idx";
DROP INDEX IF EXISTS "orders_shipped_at_idx";
DROP INDEX IF EXISTS "orders_confirmed_at_idx";
DROP INDEX IF EXISTS "orders_delivered_at_idx";
