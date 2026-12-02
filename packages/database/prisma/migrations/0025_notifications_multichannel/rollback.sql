-- Manual rollback for 0025. Then delete its row from _prisma_migrations.
-- The old unique (order_id, event_key, channel) is not restored if rows
-- created since would violate it (repeated events, resends): check first with
--   SELECT order_id, event_key, channel, count(*) FROM notification_messages
--    WHERE order_id IS NOT NULL GROUP BY 1, 2, 3 HAVING count(*) > 1;
ALTER TABLE "notification_rules" DROP CONSTRAINT IF EXISTS "notification_rules_channel_check";
ALTER TABLE "notification_templates" DROP CONSTRAINT IF EXISTS "notification_templates_category_check";
ALTER TABLE "notification_templates" DROP CONSTRAINT IF EXISTS "notification_templates_channel_check";
ALTER TABLE "notification_templates" DROP CONSTRAINT IF EXISTS "notification_templates_locale_check";
ALTER TABLE "notification_messages" DROP CONSTRAINT IF EXISTS "notification_messages_category_check";
ALTER TABLE "notification_messages" DROP CONSTRAINT IF EXISTS "notification_messages_channel_check";
ALTER TABLE "notification_messages" DROP CONSTRAINT IF EXISTS "notification_messages_status_check";
DROP INDEX IF EXISTS "notification_messages_order_id_created_at_idx";
DROP INDEX IF EXISTS "notification_messages_dedup_key_key";
ALTER TABLE "notification_messages" DROP COLUMN IF EXISTS "dedup_key";
CREATE UNIQUE INDEX IF NOT EXISTS "notification_messages_order_id_event_key_channel_key" ON "notification_messages" ("order_id", "event_key", "channel");
