-- Manual rollback for 0008. Drops every customer account: roll back 0010 and
-- 0009 first. Then delete the 0008 row from _prisma_migrations.
DROP TABLE IF EXISTS "account_consents";
DROP TABLE IF EXISTS "account_addresses";
DROP TABLE IF EXISTS "customer_sessions";
DROP TABLE IF EXISTS "customer_accounts";
