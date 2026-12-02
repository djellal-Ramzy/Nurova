-- Sign-in attempts gain an "error" outcome: the server failed after the
-- attempt was reserved (transaction failure, crash). Such attempts are not
-- counted towards a lockout, so a user with the right password is never
-- locked out by our own failures.
--
-- Widening only: every existing row already satisfies the new constraint.
-- NOT VALID then VALIDATE avoids holding an exclusive lock during the scan.

ALTER TABLE "auth_attempts" DROP CONSTRAINT "auth_attempts_outcome_check";

ALTER TABLE "auth_attempts" ADD CONSTRAINT "auth_attempts_outcome_check"
  CHECK (outcome IN ('pending', 'failure', 'success', 'blocked', 'error')) NOT VALID;

ALTER TABLE "auth_attempts" VALIDATE CONSTRAINT "auth_attempts_outcome_check";
