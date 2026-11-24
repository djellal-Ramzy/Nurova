-- Manual rollback of 0004 (not run by Prisma). Loses throttling history only;
-- sign-in events remain in audit_logs.
DROP TABLE IF EXISTS "auth_attempts";
DELETE FROM _prisma_migrations WHERE migration_name = '0004_auth_attempts';
