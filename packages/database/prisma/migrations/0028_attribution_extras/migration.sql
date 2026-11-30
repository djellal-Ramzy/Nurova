-- Phase 4, task G1: what the last touch adds for ad reporting.
-- ttp: TikTok's browser id (stored only with ads consent, like fbp / fbc);
-- landing_path: the first page seen (path only, no query);
-- referrer_host: the site the visitor came from (host only). Additive.

ALTER TABLE "order_attributions"
  ADD COLUMN "ttp" TEXT,
  ADD COLUMN "landing_path" TEXT,
  ADD COLUMN "referrer_host" TEXT;
