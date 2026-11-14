-- =====================================================================
--  NUVORA — Migration 0002 : contraintes, index partiels, séquences,
--  triggers. À appliquer APRÈS la migration générée depuis schema.prisma
--  (0001_init). Tout ce qui est ici est inexprimable dans le schéma Prisma.
-- =====================================================================

-- ---------------------------------------------------------------------
--  1. Intégrité des stocks : dernier rempart contre la double vente.
-- ---------------------------------------------------------------------
ALTER TABLE inventory_items
  ADD CONSTRAINT inventory_items_non_negative
    CHECK (on_hand >= 0 AND reserved >= 0 AND reserved <= on_hand);

ALTER TABLE inventory_items
  ADD COLUMN available integer GENERATED ALWAYS AS (on_hand - reserved) STORED;

ALTER TABLE stock_reservations
  ADD CONSTRAINT stock_reservations_qty_positive CHECK (quantity > 0);

ALTER TABLE order_items
  ADD CONSTRAINT order_items_qty_positive CHECK (quantity > 0),
  ADD CONSTRAINT order_items_returned_lte_qty CHECK (returned_qty <= quantity),
  ADD CONSTRAINT order_items_fulfilled_lte_qty CHECK (fulfilled_qty <= quantity);

ALTER TABLE cart_items
  ADD CONSTRAINT cart_items_qty_positive CHECK (quantity > 0);

-- ---------------------------------------------------------------------
--  2. Montants et bornes.
-- ---------------------------------------------------------------------
ALTER TABLE product_variants
  ADD CONSTRAINT product_variants_price_non_negative CHECK (price >= 0),
  ADD CONSTRAINT product_variants_compare_at_gte_price
    CHECK (compare_at_price IS NULL OR compare_at_price >= price);

ALTER TABLE quantity_tiers
  ADD CONSTRAINT quantity_tiers_min_qty CHECK (min_qty >= 2);

ALTER TABLE orders
  ADD CONSTRAINT orders_totals_non_negative
    CHECK (subtotal >= 0 AND discount_total >= 0 AND shipping_fee >= 0 AND total >= 0 AND cod_amount >= 0),
  ADD CONSTRAINT orders_delivery_mode CHECK (delivery_mode IN ('home', 'stop_desk')),
  ADD CONSTRAINT orders_stop_desk_required
    CHECK (delivery_mode <> 'stop_desk' OR stop_desk_id IS NOT NULL);

ALTER TABLE reviews
  ADD CONSTRAINT reviews_rating_range CHECK (rating BETWEEN 1 AND 5);

ALTER TABLE discounts
  ADD CONSTRAINT discounts_value_type
    CHECK (value_type IN ('percentage', 'fixed_amount', 'free_shipping', 'buy_x_get_y')),
  ADD CONSTRAINT discounts_percentage_range
    CHECK (value_type <> 'percentage' OR (value > 0 AND value <= 100)),
  ADD CONSTRAINT discounts_bxgy_fields
    CHECK (value_type <> 'buy_x_get_y' OR (buy_quantity > 0 AND get_quantity > 0)),
  ADD CONSTRAINT discounts_dates CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);

ALTER TABLE watchlist_entries
  ADD CONSTRAINT watchlist_expires_in_future CHECK (expires_at > created_at);

-- Téléphone E.164 algérien : +213 suivi de 9 chiffres (mobile 5/6/7, fixe 2/3/4).
ALTER TABLE customers
  ADD CONSTRAINT customers_phone_e164_format CHECK (phone_e164 ~ '^\+213[2-7][0-9]{8}$');
ALTER TABLE orders
  ADD CONSTRAINT orders_shipping_phone_format CHECK (shipping_phone_e164 ~ '^\+213[2-7][0-9]{8}$');

-- ---------------------------------------------------------------------
--  3. Unicité avec NULL (PG15+) : la grille tarifaire et le mapping géo.
--     L'index unique Prisma laisse passer les doublons quand account_id
--     ou max_weight_grams est NULL ; on le remplace.
-- ---------------------------------------------------------------------
DROP INDEX IF EXISTS shipping_rates_provider_id_account_id_wilaya_id_delivery_mo_key;
CREATE UNIQUE INDEX shipping_rates_scope_unique
  ON shipping_rates (provider_id, account_id, wilaya_id, delivery_mode, max_weight_grams)
  NULLS NOT DISTINCT;

DROP INDEX IF EXISTS provider_location_mappings_provider_id_commune_id_key;
CREATE UNIQUE INDEX provider_location_mappings_scope_unique
  ON provider_location_mappings (provider_id, wilaya_id, commune_id)
  NULLS NOT DISTINCT;

-- ---------------------------------------------------------------------
--  4. Index partiels : les requêtes chaudes filtrent presque toujours
--     sur un sous-ensemble (actifs, non supprimés, en attente).
-- ---------------------------------------------------------------------
CREATE INDEX users_email_active ON users (lower(email)) WHERE deleted_at IS NULL;
CREATE INDEX customers_active_last_order ON customers (last_order_at DESC) WHERE deleted_at IS NULL;

CREATE INDEX products_active_published ON products (published_at DESC)
  WHERE status = 'active' AND deleted_at IS NULL;
CREATE INDEX product_variants_sellable ON product_variants (product_id, position)
  WHERE is_active = true AND deleted_at IS NULL;

-- File du Confirmation Center : commandes à traiter, triées par ancienneté.
CREATE INDEX orders_confirmation_queue ON orders (risk_level, created_at)
  WHERE confirmation_status IN ('awaiting', 'no_answer', 'manual_review')
    AND status IN ('pending', 'awaiting_confirmation');
-- Rappels échus.
CREATE INDEX orders_callbacks_due ON orders (callback_at)
  WHERE callback_at IS NOT NULL AND confirmation_status = 'awaiting';
-- Commandes à expédier.
CREATE INDEX orders_ready_to_ship ON orders (created_at)
  WHERE status IN ('confirmed', 'preparing', 'ready_to_ship');
-- Doublons : même téléphone, fenêtre courte.
CREATE INDEX orders_recent_by_phone ON orders (shipping_phone_e164, created_at DESC)
  WHERE status NOT IN ('cancelled', 'delivered', 'returned');

CREATE INDEX stock_reservations_expiring ON stock_reservations (expires_at)
  WHERE status = 'active';

CREATE INDEX shipments_open ON shipments (provider_id, updated_at)
  WHERE status NOT IN ('delivered', 'returned', 'cancelled');

CREATE INDEX watchlist_active_phone ON watchlist_entries (phone_e164)
  WHERE lifted_at IS NULL;

CREATE INDEX coupons_active_code ON coupons (code) WHERE is_active = true;
CREATE INDEX discounts_automatic_live ON discounts (priority)
  WHERE method = 'automatic' AND is_active = true AND deleted_at IS NULL;

CREATE INDEX outbox_pending ON outbox_messages (next_attempt_at)
  WHERE status IN ('pending', 'failed');
CREATE INDEX marketing_events_pending ON marketing_events (next_attempt_at)
  WHERE status IN ('queued', 'failed');
CREATE INDEX notification_messages_pending ON notification_messages (next_attempt_at)
  WHERE status IN ('queued', 'failed');
CREATE INDEX payout_lines_open ON payout_lines (payout_id)
  WHERE match_status IN ('unmatched', 'variance');
CREATE INDEX admin_notifications_unread ON admin_notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;
CREATE INDEX reviews_public ON reviews (product_id, created_at DESC) WHERE status = 'approved';

-- ---------------------------------------------------------------------
--  5. Tables append-only volumineuses : BRIN sur created_at.
-- ---------------------------------------------------------------------
CREATE INDEX audit_logs_created_brin        ON audit_logs        USING brin (created_at);
CREATE INDEX stock_movements_created_brin   ON stock_movements   USING brin (created_at);
CREATE INDEX integration_logs_created_brin  ON integration_logs  USING brin (created_at);
CREATE INDEX webhook_events_received_brin   ON webhook_events    USING brin (received_at);
CREATE INDEX shipment_events_created_brin   ON shipment_events   USING brin (created_at);

-- ---------------------------------------------------------------------
--  6. Recherche produit : tsvector maintenu par trigger + trigram.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION product_translations_search_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('nuvora_search', normalize_search_text(NEW.title)), 'A') ||
    setweight(to_tsvector('nuvora_search', normalize_search_text(coalesce(NEW.short_description, ''))), 'B') ||
    setweight(to_tsvector('nuvora_search', normalize_search_text(coalesce(NEW.description, ''))), 'C');
  RETURN NEW;
END $$;

CREATE TRIGGER product_translations_search_trg
  BEFORE INSERT OR UPDATE OF title, short_description, description
  ON product_translations
  FOR EACH ROW EXECUTE FUNCTION product_translations_search_update();

CREATE INDEX product_translations_search_gin ON product_translations USING gin (search_vector);
CREATE INDEX product_translations_title_trgm ON product_translations
  USING gin (normalize_search_text(title) gin_trgm_ops);
CREATE INDEX product_variants_sku_trgm ON product_variants USING gin (sku gin_trgm_ops);

-- ---------------------------------------------------------------------
--  7. Numérotation : commandes et factures.
--     Commandes : séquence simple (les trous sont acceptables).
--     Factures : numérotation sans trou par année, verrouillée par ligne
--     (obligation comptable), à appeler dans la transaction d'émission.
-- ---------------------------------------------------------------------
CREATE SEQUENCE order_number_seq START 1;

CREATE OR REPLACE FUNCTION next_order_number()
RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT 'NV-' || to_char(now() AT TIME ZONE 'Africa/Algiers', 'YYYY') || '-'
         || lpad(nextval('order_number_seq')::text, 6, '0');
$$;

CREATE TABLE invoice_counters (
  year        integer PRIMARY KEY,
  last_number integer NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION next_invoice_number()
RETURNS text LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  y integer := extract(year FROM now() AT TIME ZONE 'Africa/Algiers')::integer;
  n integer;
BEGIN
  INSERT INTO invoice_counters (year, last_number) VALUES (y, 0)
    ON CONFLICT (year) DO NOTHING;
  UPDATE invoice_counters SET last_number = last_number + 1
    WHERE year = y RETURNING last_number INTO n;   -- verrou de ligne : pas de trou, pas de doublon
  RETURN 'FA-' || y || '-' || lpad(n::text, 6, '0');
END $$;

-- ---------------------------------------------------------------------
--  8. Journal d'audit et historiques : append-only au niveau SQL.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION forbid_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME;
END $$;

CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER stock_movements_immutable
  BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER order_status_history_immutable
  BEFORE UPDATE OR DELETE ON order_status_history FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------
--  9. Compteurs de promotions : incrément atomique côté SQL.
--     À utiliser depuis le service : SELECT apply_coupon_usage($coupon, $discount)
--     dans la même transaction que la création de la commande.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION apply_coupon_usage(p_coupon uuid, p_discount uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
DECLARE ok boolean;
BEGIN
  UPDATE discounts SET usage_count = usage_count + 1
    WHERE id = p_discount
      AND (usage_limit IS NULL OR usage_count < usage_limit)
    RETURNING true INTO ok;
  IF ok IS NOT TRUE THEN RETURN false; END IF;

  IF p_coupon IS NOT NULL THEN
    UPDATE coupons SET usage_count = usage_count + 1
      WHERE id = p_coupon
        AND (usage_limit IS NULL OR usage_count < usage_limit)
      RETURNING true INTO ok;
    IF ok IS NOT TRUE THEN
      RAISE EXCEPTION 'coupon_exhausted' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN true;
END $$;
