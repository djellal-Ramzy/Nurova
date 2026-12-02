-- Manual rollback for 0009. Then delete the 0009 row from _prisma_migrations.
DROP TABLE IF EXISTS "account_tokens";
