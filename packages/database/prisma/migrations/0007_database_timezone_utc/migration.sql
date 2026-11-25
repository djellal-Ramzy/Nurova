-- Prisma maps DateTime to `timestamp` (no time zone) holding UTC, and fills
-- @default(now()) itself, in UTC. Raw SQL is different: a JS Date sent as a
-- parameter arrives as timestamptz, and comparing it with a `timestamp`
-- column converts in the *session* time zone. On a server running in e.g.
-- Europe/Paris that shifts every raw-SQL time comparison by an hour or two
-- (found by the e-mail outbox: a message scheduled for a retry looked due at
-- once). now() and CURRENT_TIMESTAMP in raw SQL have the same problem.
--
-- Fix: the database itself runs in UTC, whatever the server's setting.
-- Applies to new connections. No data is rewritten.

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
END
$$;
