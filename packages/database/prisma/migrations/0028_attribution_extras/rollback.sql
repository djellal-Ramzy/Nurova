-- Manual rollback for 0028. Then delete its row from _prisma_migrations.
-- Drops the three columns (the same values stay in first_touch / last_touch, except ttp).
ALTER TABLE "order_attributions"
  DROP COLUMN IF EXISTS "referrer_host",
  DROP COLUMN IF EXISTS "landing_path",
  DROP COLUMN IF EXISTS "ttp";
