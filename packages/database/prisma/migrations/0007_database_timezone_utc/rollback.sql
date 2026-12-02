-- Manual rollback for 0007: back to the server's default time zone.
-- Then delete the 0007 row from _prisma_migrations.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I RESET timezone', current_database());
END
$$;
