# NUVORA — Architecture de base de données

PostgreSQL 16 · Prisma 6 · 88 tables · validé avec le moteur de schéma Prisma 6.19.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `prisma/schema.prisma` | Schéma complet, source de vérité pour Prisma Client |
| `prisma/migrations/0000_init_extensions/migration.sql` | Extensions, fonction `uuid_generate_v7()`, configuration de recherche FR/AR. **À appliquer avant** la première migration Prisma |
| `prisma/migrations/0002_constraints_and_indexes/migration.sql` | CHECK, colonne générée `available`, index partiels, BRIN, trigger de recherche, séquences de numérotation, tables append-only. **À appliquer après** `0001_init` généré par `prisma migrate dev --create-only` |

Ordre : `0000` → `0001_init` (généré) → `0002`. Les trois vivent dans le dossier `migrations` de Prisma et sont rejoués par `prisma migrate deploy`.

## Décisions structurantes

**Clés primaires UUID v7.** Ordonnées dans le temps, donc insertions séquentielles dans les index, 16 octets natifs. Les tables append-only volumineuses (`audit_logs`, `stock_movements`, `shipment_events`, `integration_logs`, `webhook_events`, `outbox_messages`, `order_status_history`, `payment_transactions`) utilisent un `BigInt` auto-incrémenté et un index BRIN.

**Statuts en `String`, pas en enum Postgres.** Les cycles de vie (commande, confirmation, expédition, paiement) évoluent avec le métier ; un enum impose une migration à chaque valeur. Les valeurs autorisées sont listées en commentaire dans le schéma et doivent être portées par des unions TypeScript + validation DTO. Les quelques invariants vraiment structurels (`value_type` des remises, `delivery_mode`) sont verrouillés par CHECK en SQL.

**Montants en `Decimal(12,2)` DZD.** Jamais de `Float`. La commande distingue `shipping_fee` (facturé au client) de `shipping_cost` (payé au transporteur) et porte `return_cost` : c'est ce qui rend le P&L par commande calculable.

**Snapshots partout où l'histoire compte.** `order_items` copie titre, SKU, options, prix, **coût unitaire** ; `orders` copie l'adresse et les noms de wilaya/commune ; `invoices` fige les mentions du vendeur et de l'acheteur ; `order_discounts` fige la remise appliquée. Modifier le catalogue ne modifie jamais une commande passée.

**Téléphone = identité client.** `customers.phone_e164` unique, format vérifié par CHECK (`+213` + 9 chiffres). Le profil de risque est une table 1:1 d'agrégats recalculés à chaque issue de commande, jamais une liste noire opaque.

**Stock : trois niveaux de défense.** Décrément atomique en une requête (`UPDATE … WHERE on_hand - reserved >= :q`), CHECK `reserved <= on_hand` et `on_hand >= 0` en base, et le livre `stock_movements` (append-only, trigger) comme source de vérité historique. Les réservations ont une expiration et sont libérées par job.

**Multi-transporteurs par familles d'API.** `delivery_providers.api_family` (yalidine, ecotrack, procolis, zr_new, noest, maystro) pointe vers l'adaptateur ; plusieurs comptes par transporteur ; `provider_location_mappings` et `stop_desks` traduisent notre référentiel vers les identifiants du transporteur. Jamais de correspondance par nom de commune.

**Réconciliation COD modélisée comme le flux réel.** `payouts` (bordereau de versement) et `payout_lines` (une ligne par colis, avec `expected`, `collected`, `variance`, `match_status`). Les écarts se résolvent ligne par ligne avec un motif.

**Promotions : règle + codes.** `discounts` porte la règle (pourcentage, montant, livraison offerte, buy X get Y, conditions, limites, combinabilité) ; `coupons` porte les codes (partagé ou à usage unique, assignable à un téléphone) ; `coupon_redemptions` porte la limite par client ; `order_discounts` est le snapshot. Les compteurs s'incrémentent via `apply_coupon_usage()` en SQL, atomiquement, dans la transaction de commande. Les paliers de quantité (`quantity_tiers`) et les bundles (`bundle_items`) sont du catalogue, pas des remises.

**Notifications : deux flux.** Clients : `notification_templates` (par événement × canal × langue, avec le nom du modèle WhatsApp approuvé), `notification_rules` (canal principal, repli, délai, conditions) et `notification_messages` (file + journal, un message par canal, déduplication `(order_id, event_key, channel)`). Équipe : `admin_notifications` + `admin_notification_preferences`. Les messages marketing et transactionnels sont séparés par `category`, et l'opt-in marketing vit sur `customers`.

**Fiabilité.** `outbox_messages` écrit dans la transaction métier et consommé par un worker ; `idempotency_keys` pour le checkout et les appels sortants ; `shipments.idempotency_key` unique ; `marketing_events` unique sur `(platform, event_id)` pour la déduplication navigateur/serveur ; `webhook_events` unique sur `(source, external_id)`.

**Conformité 25-11.** `risk_assessments` trace règles déclenchées, poids et version ; `watchlist_entries.expires_at` obligatoire ; `consent_records` conserve la preuve de consentement ; `data_subject_requests` outille les demandes d'accès et d'effacement ; `customers.deleted_at` sert à l'anonymisation. `audit_logs` est immuable par trigger.

**Redéployable par configuration.** `store_settings` (marque, mentions légales RC/NIF/NIS, thème, feature flags) et `integration_credentials` (secrets chiffrés, versionnés) : aucune valeur propre à un commerçant dans le code.

## Ce qui est volontairement absent

- Multi-tenant, multi-devise, multi-entrepôt complexe (un `inventory_locations` simple suffit : vendable, retours en contrôle, endommagé).
- Panier abandonné en tant que module : `carts` porte `status` et `last_activity_at`, c'est suffisant pour une relance plus tard.
- Metafields typés configurables : `products.attributes` JSONB avec index GIN.

## Points à trancher côté application

1. Union TypeScript et validation `class-validator` pour chaque colonne de statut (voir les commentaires du schéma).
2. Clé de chiffrement d'`integration_credentials` hors base (variable d'environnement ou KMS), rotation par `key_version`.
3. Tâches planifiées : expiration des réservations, purge de la watchlist, relance de l'outbox, recalcul des `customer_risk_profiles`.
4. Rapports et agrégations par jour : toujours en `Africa/Algiers` (les fonctions SQL de numérotation le font déjà).
