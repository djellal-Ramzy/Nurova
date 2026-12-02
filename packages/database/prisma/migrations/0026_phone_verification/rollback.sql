-- Manual rollback for 0026. Then delete its row from _prisma_migrations.
-- Drops every phone verification challenge (codes are short-lived; orders.phone_verified_at is kept).
DROP TABLE IF EXISTS "confirmation_challenges";
