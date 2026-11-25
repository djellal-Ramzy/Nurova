-- Manual rollback for 0012 (unlinks every Google account). Then delete the
-- 0012 row from _prisma_migrations.
DROP TABLE IF EXISTS "customer_identities";
