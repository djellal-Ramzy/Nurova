-- 0026 — phone_verification (task C6, spec §5 and §7.2).
-- Additive: one new table. No existing table or row is changed.
--
-- One-time codes sent to the order's phone. Only an HMAC of the code is
-- stored; at most one active challenge per order (partial unique index).

CREATE TABLE "confirmation_challenges" (
  "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
  "order_id" UUID NOT NULL,
  "channel" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "send_count" INTEGER NOT NULL DEFAULT 1,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "last_sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "verified_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "confirmation_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "confirmation_challenges_channel_check" CHECK ("channel" IN ('sms', 'whatsapp')),
  CONSTRAINT "confirmation_challenges_status_check" CHECK ("status" IN ('active', 'verified', 'expired', 'locked')),
  CONSTRAINT "confirmation_challenges_attempts_check" CHECK ("attempts" >= 0),
  CONSTRAINT "confirmation_challenges_send_count_check" CHECK ("send_count" >= 1),
  CONSTRAINT "confirmation_challenges_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "confirmation_challenges_one_active_per_order" ON "confirmation_challenges" ("order_id") WHERE "status" = 'active';
CREATE INDEX "confirmation_challenges_order_id_created_at_idx" ON "confirmation_challenges" ("order_id", "created_at");
CREATE INDEX "confirmation_challenges_last_sent_at_idx" ON "confirmation_challenges" ("last_sent_at");
