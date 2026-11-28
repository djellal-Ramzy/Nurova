-- 0025 — notifications_multichannel (task C4, spec §5 and §14).
-- Additive: one nullable column, one unique index, CHECKs added NOT VALID
-- then validated (safe on populated tables). No data is changed.

-- An order can get the same event more than once (a second failed delivery,
-- a resend): uniqueness moves from (order, event, channel) to an explicit
-- dedup key chosen by NotificationService.
DROP INDEX IF EXISTS "notification_messages_order_id_event_key_channel_key";
ALTER TABLE "notification_messages" ADD COLUMN "dedup_key" TEXT;
CREATE UNIQUE INDEX "notification_messages_dedup_key_key" ON "notification_messages" ("dedup_key");
CREATE INDEX "notification_messages_order_id_created_at_idx" ON "notification_messages" ("order_id", "created_at");

ALTER TABLE "notification_messages"
  ADD CONSTRAINT "notification_messages_status_check" CHECK ("status" IN (
    'queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'skipped_opt_out', 'skipped_no_provider', 'dead'
  )) NOT VALID,
  ADD CONSTRAINT "notification_messages_channel_check" CHECK ("channel" IN ('email', 'sms', 'whatsapp')) NOT VALID,
  ADD CONSTRAINT "notification_messages_category_check" CHECK ("category" IN ('security', 'transactional', 'marketing')) NOT VALID;
ALTER TABLE "notification_messages" VALIDATE CONSTRAINT "notification_messages_status_check";
ALTER TABLE "notification_messages" VALIDATE CONSTRAINT "notification_messages_channel_check";
ALTER TABLE "notification_messages" VALIDATE CONSTRAINT "notification_messages_category_check";

ALTER TABLE "notification_templates"
  ADD CONSTRAINT "notification_templates_locale_check" CHECK ("locale" IN ('ar', 'fr', 'en')) NOT VALID,
  ADD CONSTRAINT "notification_templates_channel_check" CHECK ("channel" IN ('email', 'sms', 'whatsapp')) NOT VALID,
  ADD CONSTRAINT "notification_templates_category_check" CHECK ("category" IN ('transactional', 'marketing')) NOT VALID;
ALTER TABLE "notification_templates" VALIDATE CONSTRAINT "notification_templates_locale_check";
ALTER TABLE "notification_templates" VALIDATE CONSTRAINT "notification_templates_channel_check";
ALTER TABLE "notification_templates" VALIDATE CONSTRAINT "notification_templates_category_check";

ALTER TABLE "notification_rules"
  ADD CONSTRAINT "notification_rules_channel_check" CHECK ("channel" IN ('email', 'sms', 'whatsapp')) NOT VALID;
ALTER TABLE "notification_rules" VALIDATE CONSTRAINT "notification_rules_channel_check";
