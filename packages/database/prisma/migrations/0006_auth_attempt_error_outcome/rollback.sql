-- Manual rollback for 0006 (Prisma has no down migrations). "error" rows are
-- operational data about our own failures; they are removed so the narrower
-- constraint can be restored. Then delete the 0006 row from _prisma_migrations.

DELETE FROM "auth_attempts" WHERE outcome = 'error';

ALTER TABLE "auth_attempts" DROP CONSTRAINT "auth_attempts_outcome_check";

ALTER TABLE "auth_attempts" ADD CONSTRAINT "auth_attempts_outcome_check"
  CHECK (outcome IN ('pending', 'failure', 'success', 'blocked'));
