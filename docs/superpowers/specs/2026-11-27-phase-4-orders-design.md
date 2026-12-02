# Phase 4 — Orders: design (revision 3)

Status: **draft for final approval**. Nothing here is implemented.
Plan: `docs/superpowers/plans/2026-11-27-phase-4-orders.md`.

Revision 3 adds your answers: the initial Algerian provider catalogue with
API families (§8.10), provider-supplied vs manual/file data for locations and
rates (§8.6), expiry only for orders awaiting confirmation (§7), and the
settled defaults (§4, §20). Manual shipping is in the first usable release;
the provider-independent layer is built and tested with mock providers
without waiting for any carrier's documentation.

Revision 2 adds, at your request: configurable confirmation rules kept
separate from phone verification and fraud review; the agreed stock lifecycle
with safe shipment failures; hashed IPs with retention; a store default parcel
weight; provider-independent shipping (direct, aggregator, manual), owner-run
shipping settings, synced locations and rates, customer choice of carrier; no
SMS or WhatsApp sending until a provider is chosen and configured.

NUVORA is one store (not SaaS, not multi-tenant: no `storeId`/`tenantId`
anywhere), selling in Algeria, prices in DZD, Cash on Delivery first.

---

## 1. What already exists (reuse, don't rebuild)

The Prisma schema was designed ahead of this phase. Most tables exist; **no
service, controller or route uses them yet**.

| Area | Exists | State |
| --- | --- | --- |
| Orders | `orders`, `order_items` (snapshots), `order_status_history` (append-only by trigger), `order_notes`, `verification_attempts`, `invoices`, `next_order_number()` | tables only |
| Stock | `InventoryService.reserve / release / commit` (row lock, `stock_reservations`, sale movement on commit), `MAIN` location | **implemented and tested**; no `DAMAGED`/`RETURNS_QC` location rows |
| Cart | `CartService` (guest/account cart, claim), `CartViewService`, `isSellable()` | implemented; ignores `quantity_tiers` |
| Customers & risk | `customers` (by E.164 phone), `customer_risk_profiles`, `risk_rules`, `risk_assessments`, `watchlist_entries` | tables only |
| Shipping | `delivery_providers`, `delivery_provider_accounts`, `integration_credentials`, `shipping_rates`, `shipping_rules`, `shipments`, `shipment_events`, `stop_desks`, `provider_location_mappings`, `webhook_events`, `integration_logs` | tables only, **no encryption helper** |
| Returns, payments | `returns`, `return_items`, `payments`, `payment_transactions`, `payouts`, `payout_lines` | tables only |
| Notifications | `notification_templates / rules / messages`; e-mail outbox runs on `notification_messages` (`EmailDispatcherService`) | e-mail only |
| Reliability | `outbox_messages`, `idempotency_keys` | tables only |
| Settings | `store_settings (namespace, key, value jsonb)` | **no reader or writer** |
| Attribution | `order_attributions`, `marketing_events`, `consent_records` | tables only |
| Geography | `wilayas`, `communes`, `GET /geo/wilayas[/:id/communes]` | **tables empty** |
| Auth/audit | staff RBAC (`orders.*`, `shipping.*`, `payouts.*`, `customers.manage_risk`, `integrations.manage`, `settings.*` already in the catalog), customer auth, CSRF guards, throttler (in-memory), `AuditService`, request context | implemented |
| Phone | `normalizeAlgerianPhone()`; CHECK `^\+213[2-7][0-9]{8}$` | implemented |
| Jobs | interval workers + advisory lock, `SKIP LOCKED` claims; Redis configured, unused | pattern to reuse |
| Web | `/checkout`, `/track-order` placeholders; `/account/orders` list | placeholders |

## 2. Gaps and external dependencies

1. **Geography dataset** — tables empty; needs a verified official source.
2. **Secret encryption** — `integration_credentials.encrypted_data` has no writer.
3. **Settings service** — typed, validated access to `store_settings` with an
   admin API; everything "configurable" in this phase goes through it.
4. **Generic outbox worker** — only e-mail has one.
5. **Shared pricing** — cart and checkout must price identically (tiers, weight, fees).
   Implemented in `modules/pricing` (B1): a product's tier is reached by its
   units summed over all its lines; a tier never raises a price (lower of
   variant price and best active tier); unit weight = variant, else product,
   else `shipping.defaultParcelWeightGrams` (flagged); free shipping is judged
   on the tier-priced subtotal.
6. **Providers** — no carrier, aggregator, SMS or WhatsApp provider has been
   reviewed. The Yalidine docs are behind a sign-in I could not pass; nothing
   provider-specific is designed. Each real adapter waits for its official
   documentation and test credentials (task P0 per provider).
7. **Discounts/coupons** — out of scope (`discount_total = 0`); pricing keeps a seam.

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Web[apps/web Next 16]
    CO[Checkout / Buy Now]:::w
    OP[Order page + tracking]:::w
    AD[Back office: orders, queue, returns,\nSettings → Shipping Providers]:::w
  end
  subgraph API[apps/api NestJS]
    CK[checkout] --> OC[OrderCreationService]
    OC --> PR[pricing]
    OC --> INV[InventoryService]
    OC --> RK[risk]
    OC --> OB[(outbox)]
    OT[OrderTransitionService\nstate machine] --> INV
    OT --> PAY[payments COD]
    OT --> OB
    CF[confirmation:\nqueue · phone verification · auto policy] --> OT
    SH[ShippingService\nunified interface] --> REG[ProviderRegistry]
    REG --> A1[direct adapter]:::p
    REG --> A2[aggregator adapter]:::p
    REG --> A3[manual adapter]
    REG --> AM[mock adapters - tests]:::t
    SYNC[sync jobs: locations · stop desks · rates] --> REG
    WH[webhooks + polling] --> ING[ShipmentEventIngestor] --> OT
    OB --> SH
    OB --> NT[NotificationService] --> CH[channel transports:\nemail · sms · whatsapp]
    ST[SettingsService] -.-> CF & SH & NT & PR
    SB[SecretBox] -.-> SH & NT
  end
  CO --> CK
  CK -->|delivery options from local data only| SH
  OP --> API
  AD --> API
  classDef p stroke-dasharray: 4 3
  classDef t fill:#eee
```

Dashed adapters are written only after their provider's docs are reviewed.

Modules (`apps/api/src/modules`): `checkout`, `orders` (creation, state
machine, transitions, edits, queries), `order-access` (guest token, tracking),
`confirmation` (call queue, phone verification, auto-confirm policy — three
separate services), `pricing`, `risk`, `payments`, `shipping` (core,
registry, connections, sync, shipments, webhooks), `shipping/providers/<code>/`
(the only place a provider is named), `notifications` (+ `channels/<provider>/`),
`settings`, `integrations` (SecretBox, credentials), `outbox`, `returns`,
`attribution`.

Rules:
- `checkout` and `orders` depend on `ShippingService` only, never on an adapter.
- **Only `OrderTransitionService` writes `orders.status`** (compare-and-set on
  status + `version`, history row, effects and outbox in the same transaction).
- **Only `OrderCreationService` creates orders** (Buy Now, cart, later staff).
- **Only `InventoryService` touches stock.**
- **No outbound HTTP inside a database transaction.**

---

## 4. Settings (all "configurable" values)

`SettingsService.get(namespace)` / `update(namespace, value, actor)` over
`store_settings`, one validated schema per namespace, defaults in code, audit
`settings.updated` with before/after, admin screens under
`/admin/settings/*` (`settings.read` / `settings.write`).

| Namespace | Keys (default) |
| --- | --- |
| `confirmation` | `expiryHours` (72), `maxCallAttempts` (4), `callLockMinutes` (10), `callbackReminderMinutes` (15) |
| `phone_verification` | `mode`: `off \| optional \| required_for_risk` (`off`), `riskThreshold` (`medium`), `codeTtlMinutes` (10), `maxAttempts` (5), `resendSeconds` (60), `maxSendsPerOrder` (3), `maxSendsPerPhonePerDay` (5) |
| `auto_confirmation` | `enabled` (false), `maxTotal` ("15000.00"), `maxRiskLevel` (`low`), `minDeliveredOrders` (2), `requirePhoneVerified` (false) |
| `shipping` | `customerSelectsProvider` (false), `defaultParcelWeightGrams` (1000), `rateMaxAgeHours` (168 = 7 days). Stale provider rates are always hidden from checkout until a successful sync (no "warn" mode). The default provider is the connection's own `is_default` flag (§5.2), not a setting, so there is one source of truth |
| `privacy` | `storeIpHash` (true), `ipHashRetentionDays` (90, applies only when hashing is on), `userAgentRetentionDays` (90) |
| `notifications` | `smsEnabled`, `whatsappEnabled` (false), `smsConnectionId`, `whatsappConnectionId` (null). SMS and WhatsApp have no provider: they stay disabled and cannot be enabled until a provider connection exists |

Definitions (kind, default, limits) live in `@nuvora/contracts` (`STORE_SETTINGS`)
and are shared by the API and the admin forms. `GET /settings`,
`GET /settings/:namespace`, `PUT /settings/:namespace` (any subset of fields;
`400 invalid_settings` with one message per field, nothing saved).

Settled defaults (your answers): expiry 72 h, default weight 1000 g, rate
freshness 7 days with stale rates hidden, IP hash retention 90 days,
auto-confirmation disabled, no SMS and no WhatsApp provider — confirmation is
by staff call (manual workflow) for now.

Phone verification, fraud review and auto-confirmation are **three settings,
three services**: auto-confirmation reads their results, never triggers or
changes them.

---

## 5. Data model — existing vs new

Migrations additive, each with `rollback.sql`, numbered in landing order from
`0021`. No existing data changed (no orders, shipments or connections exist in
any environment; CHECKs are still added `NOT VALID` then `VALIDATE`d).

### 5.1 Mapping of requested shipping concepts

| Requested | Decision | Why |
| --- | --- | --- |
| ShippingProvider | **reuse `delivery_providers`** (+ columns) | already the provider definition, separate from accounts |
| ShippingConnection | **reuse `delivery_provider_accounts`** (+ columns) + `integration_credentials` | already one row per owner connection with encrypted credentials |
| ShippingProviderCapability | **no table** — capabilities are declared in the adapter (code, from docs); per-connection discovered extras in `delivery_provider_accounts.capabilities_snapshot jsonb` | a table would duplicate code that must change with the adapter anyway |
| ShippingMethod | **no table** — methods are the existing `delivery_mode` (`home`, `stop_desk`); enabled per connection in `delivery_provider_accounts.enabled_modes text[]` | two methods exist in Algerian COD; a table adds joins, not meaning. Revisit if a provider documents more |
| ShippingLocationMapping | **reuse `provider_location_mappings`** (+ columns) | exists with the right unique scope |
| ShippingRate | **reuse `shipping_rates`** (+ freshness) | exists (carrier cost + customer fee + weight band) |
| Shipment / ShipmentEvent | **reuse** (+ columns, status list) | exist |
| ShippingWebhookEvent | **reuse `webhook_events`** (+ `account_id`) | exists with dedup and signature flag |
| Sync history | **new `shipping_sync_runs`** | nothing records a sync run's outcome; `integration_logs` is per HTTP call |

### 5.2 Changes by migration

**`geo_dataset`** — `wilayas`, `communes`: `+ name_en text NULL`,
`+ name_normalized text` (search, name suggestions), `+ source_version text`.
Data via importer (§10), not SQL.

**`settings_and_locations`** — insert `DAMAGED` and `RETURNS_QC` rows in
`inventory_locations` (`kind` already supports them; `ON CONFLICT DO NOTHING`).

**`order_lifecycle`** — `orders`:
- `status` default `'awaiting_confirmation'`, CHECK on §6 list;
  `confirmation_status` CHECK `awaiting | in_progress | callback | manual_review | confirmed | cancelled`;
  `payment_status` CHECK `unpaid | collected | paid | failed | refunded | voided`.
- `+ version int DEFAULT 0`, `+ source` (`cart | buy_now | landing | staff`),
  `+ cart_id uuid NULL`, `+ access_token_hash text UNIQUE NULL`,
  `+ risk_score int NULL`, `+ hold_reason text NULL`,
  `+ confirmation_method` (`staff_call | phone_code | whatsapp | auto_policy`),
  `+ phone_verified_at timestamptz NULL`, `+ shipped_at`, `+ returned_at`.
- **Privacy**: `+ ip_hash text NULL` (HMAC-SHA256 of the IP, key
  `PRIVACY_HASH_KEY`, IPv6 reduced to /64 first). The key is optional:
  without it no IP-derived value is stored at all. `ip_address` is no longer
  written (column kept; there is no data in it to migrate). `user_agent`
  truncated to 256 chars; both nulled by the retention job.
- **Shipping snapshot**: `+ shipping_provider_id uuid NULL` (FK
  `delivery_providers`), `+ shipping_account_id uuid NULL` (FK accounts,
  `SET NULL` never cascades), `+ shipping_quote jsonb NULL`
  (`{providerCode, providerName, mode, fee, carrierCost, weightGrams,
  weightSource, rateId, rateSource, rateSyncedAt, quotedAt}`). `shipping_fee`
  (existing) stays the charged amount; nothing recomputes it later.
- No new queue index: the existing `(confirmation_status, callback_at)` and
  `(status, created_at)` indexes serve the call queue and the expiry job.

`order_items`: `+ weight_is_default bool DEFAULT false` (snapshot of whether
the store default weight was used).

`order_status_history` (append-only stays): the existing `source` column
records who acted (`staff | customer | system | carrier`, CHECK; no
duplicate `actor_type` column), `+ customer_account_id`, `+ reason_code`,
`+ metadata jsonb`, `+ request_id`; `field` gets a CHECK.

Implemented in migrations `0021_return_inventory_locations` (DAMAGED,
RETURNS_QC) and `0022_order_lifecycle`. Each transition returns the
`events` of its rules (`order.confirmed`, `shipment.shipped`…); sending
them (customer messages, marketing) is wired by the notification task (C4),
so nothing is queued before a consumer exists.

`verification_attempts`: no change — it already records channel, outcome,
attempt number, duration, callback time, changes and a note per call.

New **`order_lookup_attempts`** (`order_number_hash`, `ip_hash`, `success`,
`created_at`), purged after 7 days.

**`phone_verification`** — new **`confirmation_challenges`** (order, channel,
`code_hash` HMAC, status `active | verified | expired | locked`, attempts,
send count, timestamps; partial unique one active per order).

**`notifications_multichannel`** — `notification_messages`: drop unique
`(order_id, event_key, channel)`, `+ dedup_key text UNIQUE NULL`, status adds
`skipped_no_provider`; `notification_templates.locale` CHECK `ar | fr | en`.

**`shipping_integration`**
- `delivery_providers` (one row per catalogue entry, §8.10; existing
  `api_family` and `base_url` are reused for API families and per-carrier
  hosts): `+ integration_mode` (`direct | aggregator | manual`),
  `+ catalogue_status` (`listed | docs_pending | docs_reviewed | adapter_available | retired`),
  `+ website text NULL`, `+ tracking_url_template text NULL`,
  `+ is_supported bool` (false when the code no longer ships its adapter;
  history kept), `+ docs_reviewed_at`, `+ adapter_version text`. Rows upserted
  from the code catalogue at boot; never deleted. `api_family` is `none`
  until the provider's docs are reviewed (manual connections only); the
  unverified family leads stay as comments in `shipping/catalogue.ts`. An
  "Other carrier" entry covers carriers outside the catalogue.
- `delivery_provider_accounts` (= connections): `+ connection_mode`
  (`manual | api`: a connection to any provider is either recorded by hand or
  worked through its adapter; CHECK: an API connection holds a credential
  until disconnected), `+ status`
  (`untested | connected | failing | disabled | disconnected`),
  `+ enabled_modes text[] DEFAULT '{home,stop_desk}'`, `+ settings jsonb`,
  `+ capabilities_snapshot jsonb`, `+ last_tested_at`, `+ last_error`,
  `+ disconnected_at`, `+ webhook_token_hash text NULL`; `credential_id` becomes
  **nullable** (manual connections have none; a disconnected one has its
  credential destroyed). Partial unique `is_default WHERE is_default AND status <> 'disconnected'`.
- `provider_location_mappings` (also the provider's **coverage**: no row, or
  `is_deliverable = false`, means not served): `+ account_id NULL` (when a
  provider's ids differ per account), `+ status` (`suggested | confirmed | rejected`),
  `+ match_method` (`code | name_suggestion | manual`), `+ source`
  (`provider_api | provider_file | manual`), `+ is_deliverable`,
  `+ supports_home`, `+ supports_stop_desk`, `+ confirmed_by_id`,
  `+ sync_run_id NULL`.
- `stop_desks`: `+ account_id NULL`, `+ source` (as above), `+ sync_run_id NULL`.
- `shipping_rates` (already scoped to a connection by `account_id`): `source`
  CHECK widened to `api_sync | provider_file | manual` (existing default
  `manual` kept), `+ stale_after timestamptz NULL` (null for `manual` and
  `provider_file`: they never expire by age), `+ sync_run_id NULL`.
- `shipments` (provider and connection already recorded by `provider_id`,
  `account_id`): status CHECK on the §8.4 list; `+ carrier_name text NULL` (the real carrier
  for aggregator/manual shipments), `+ tracking_url text NULL`,
  `+ created_via` (`api | manual`), `+ weight_source` (`variants | default | mixed | manual`),
  `+ fee_snapshot decimal NULL` (customer fee at order time),
  `+ next_poll_at`, `+ last_event_at`; partial unique
  `(order_id) WHERE kind = 'delivery' AND status NOT IN ('cancelled','creation_failed','returned_to_sender')`.
- `webhook_events`: `+ account_id NULL`.
- New **`shipping_sync_runs`**: `id, account_id, kind (locations | stop_desks | rates),
  trigger (schedule | manual | file_import), status (running | succeeded | partial | failed),
  file_name text NULL, started_at, finished_at, counts jsonb, error text`;
  index `(account_id, kind, started_at)`. "Last successful sync" per
  connection and kind = latest `succeeded` run (shown in admin and used by
  freshness checks).

Implemented in migration `0023_shipping_integration`. The unique indexes of
`provider_location_mappings` and `stop_desks` now include `account_id`
(NULLS NOT DISTINCT), so a manual connection holds its own coverage and
stop desks. Unknown carrier statuses map to null in the adapter; the staff
alert for them is raised where events are ingested (task E3).

**`returns_approval`** — `returns`: `+ approved_by_id`, `+ approved_at`
(inspection and approval are separate steps).

**`attribution_extras`** — `order_attributions`: `+ ttp`, `+ landing_path`, `+ referrer_host`.

---

## 6. Order state machine

Order status, shipment status (§8), payment status, confirmation status and
return status are **separate fields**. Shipment events drive some order
transitions through `OrderTransitionService`; they never write the order.

| # | From → To | Actor (permission) | Guards | Inventory | Payment | Notification |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | ∅ → `awaiting_confirmation` | customer, staff (`orders.write`) | sellable, stock, address valid, quote matches, idempotency | **reserve** | COD payment `pending` | `order.placed` |
| T2 | `awaiting_confirmation` → `confirmed` | staff (`orders.confirm`), customer (phone code / WhatsApp), system (auto policy) | `manual_review` and `block_cod` holds need staff + reason | keep reservation | — | `order.confirmed` |
| T3 | `awaiting_confirmation` → `cancelled` | staff (`orders.cancel`, reason), customer, system (`confirmation.expiryHours` or `maxCallAttempts` reached → `unreachable`) | — | **release** | `cancelled` | `order.cancelled` |
| T4 | `confirmed` → `preparing` | staff (`orders.write`) | — | — | — | — |
| T5 | `confirmed`/`preparing` → `ready_to_ship` | system when a shipment reaches `created`; staff for manual shipments | live shipment exists | — | — | — |
| T6 | `confirmed`/`preparing` → `cancelled` | staff; customer only from `confirmed` | no live shipment | **release** | `cancelled` | `order.cancelled` |
| T7 | `ready_to_ship` → `cancelled` | staff (`orders.cancel` + `shipping.manage`) | shipment `cancelled` (provider cancel succeeded, or manual) | **release** | `cancelled` | `order.cancelled` |
| T8 | `ready_to_ship` → `shipped` | carrier event `handed_over`/later; staff for manual | — | **commit** (sale movement) | — | `shipment.shipped` |
| T9 | `shipped` → `out_for_delivery` | carrier / staff (manual) | — | — | — | `shipment.out_for_delivery` |
| T10 | `shipped`/`out_for_delivery`/`failed_delivery` → `delivered` | carrier / staff (manual) | — | — | `collected` | `order.delivered` |
| T11 | `out_for_delivery` → `failed_delivery` | carrier / staff | — | — | — | `shipment.failed` |
| T12 | `failed_delivery` → `out_for_delivery` | carrier / staff | — | — | — | — |
| T13 | `shipped`/`out_for_delivery`/`failed_delivery` → `returning` | carrier / staff | — | — | `failed` | — |
| T14 | `returning` → `returned` | staff (`orders.write`) on reception | — | none yet (§11) | — | — |
| T15 | `delivered` → `returned` | staff, full customer return | — | none yet (§11) | refund recorded | `order.returned` |

Events whose target is not allowed from the current order status (late,
duplicated, out of order) are kept on `shipment_events` and do not move the
order backwards. If an event skips states (e.g. `delivered` while
`ready_to_ship`), the service applies the missing forward transitions in order
inside one transaction, so T8's stock commit always happens exactly once.

Edits (`awaiting_confirmation | confirmed | preparing`, no live shipment):
address, mode, provider, items; version-checked (`409 stale_order`);
reservations adjusted by delta; original unit prices kept unless staff
chooses "reprice"; risk re-assessed when phone/address change.

---

## 7. Confirmation (three separate concerns)

1. **Staff confirmation (call queue)** — `GET /orders/confirmation-queue/next`
   claims the next order (due callbacks first, then oldest) and locks it for
   `confirmation.callLockMinutes`. Staff record each call in
   `verification_attempts`: outcome (`confirmed | confirmed_modified |
   callback | no_answer | invalid_phone | cancelled | suspicious`), duration,
   callback time, changes, note; and free notes in `order_notes`. Outcomes map
   to T2/T3 or keep the order waiting; reaching `maxCallAttempts` → T3
   `unreachable` (system). Values come from settings, not code.
2. **Phone verification** — optional one-time code by SMS (or WhatsApp) per
   `phone_verification.mode`. A verified code sets `phone_verified_at`; it
   **does not** confirm the order by itself unless the auto policy says so.
   Disabled (`off`) until a provider connection exists; the setting cannot be
   switched on without one.
3. **Fraud review** — risk engine (§12) sets `risk_level` and, at high or
   `block_cod`, `confirmation_status = manual_review` + `hold_reason`. Only
   staff clear it.
4. **Auto-confirmation policy** — a separate handler reads the order's risk,
   verification and customer history; confirms (T2, `system`,
   `auto_policy`, reasons in history metadata) only when every enabled
   condition holds and no hold exists. It never cancels, never verifies, never
   clears a hold.
5. **Expiry** — a job applies T3 `unreachable` only to orders whose status
   is still `awaiting_confirmation` (including those held for
   `manual_review`), older than `confirmation.expiryHours` (default 72, admin
   setting), with no callback scheduled in the future. The query filters on
   status and the transition itself is a compare-and-set from
   `awaiting_confirmation`, so an order confirmed in the meantime is never
   touched. Confirmed, preparing or shipped orders never expire.

The success page shows the summary, COD amount, "we will call you", and the
code form only when a challenge was sent.

---

## 8. Shipping integration layer

### 8.1 Provider definitions vs connections

- **Provider definition** (code + `delivery_providers` row): code, name,
  integration mode, credential fields (which are secret), settings schema,
  static capabilities, status mapping, docs reference and review date. The code
  registry is the source of truth; rows are upserted at boot and never deleted.
- **Connection** (`delivery_provider_accounts`): the owner's account with that
  provider — encrypted credentials, enabled methods, settings, status,
  discovered capabilities, default flag. Several connections per provider are
  allowed (e.g. two depots). Disconnecting destroys the credential, sets
  `disconnected`, keeps the row so shipments, events, rates history and
  payouts still point at it.

### 8.2 Integration modes

- **Direct** — NUVORA calls the carrier's documented API with the owner's credentials.
- **Aggregator** — NUVORA calls a verified aggregator's documented API; the
  shipment records the real carrier in `carrier_name`. Which aggregator, if
  any, is your decision after reviewing its docs.
- **Manual** — no API. Staff create the shipment outside NUVORA and record
  carrier, tracking number, status changes. Always available, needs no
  credentials, and **works for every catalogue provider from day one**: the
  owner can connect "Yalidine Express (manual)" or "EMS Champion Post
  (manual)" so shipments, tracking pages and reports carry the real carrier
  name, with coverage and rates entered by hand or imported from the
  provider's file. When an API adapter later ships for that provider, the owner
  adds an API connection; the manual one and its history stay.

### 8.3 Adapter contract (`shipping/core/provider-adapter.ts`)

```ts
export type IntegrationMode = 'direct' | 'aggregator' | 'manual';
export type DeliveryMode = 'home' | 'stop_desk';
export type ShippingOperation =
  | 'testConnection' | 'getLocations' | 'getRates' | 'createShipment' | 'cancelShipment'
  | 'trackShipment' | 'getShippingLabel' | 'handleWebhook';

export type ProviderCapabilities = {
  operations: Readonly<Record<ShippingOperation, boolean>>;
  deliveryModes: readonly DeliveryMode[];
  locations: { stopDesks: boolean; usesOfficialCodes: boolean } | null;
  rates: { source: 'api' | 'manual'; byWeight: boolean };
  createShipment: { idempotentByReference: boolean; lookupByReference: boolean; twoPhase: boolean } | null;
  cancel: { allowedUntil: 'created' | 'handed_over' | 'never' } | null;
  labels: { formats: readonly ('pdf_url' | 'pdf_bytes')[] } | null;
  webhooks: { signature: 'hmac' | 'token' | 'none'; replayWindowSeconds: number | null } | null;
  tracking: { pollIntervalSeconds: number } | null;
  cod: { maxAmount: string | null };
  limits: { requestsPerMinute: number | null };      // from docs only
};

export type ProviderErrorKind =
  | 'unsupported' | 'not_configured' | 'auth_failed' | 'validation' | 'not_found'
  | 'rate_limited' | 'temporary' | 'rejected' | 'unknown_outcome';
export type ProviderError = {
  kind: ProviderErrorKind;
  message: string;                       // safe for staff, never contains secrets
  fields?: Readonly<Record<string, string>>;
  retryAfterSeconds?: number;
  providerCode?: string;                 // raw provider error code, sanitised
};
export type ProviderResult<T> = { ok: true; value: T } | { ok: false; error: ProviderError };

export type ProviderContext = {
  connectionId: string;
  credentials: Readonly<Record<string, string>>;   // decrypted in memory for this call only
  settings: Readonly<Record<string, unknown>>;
  http: ProviderHttpClient;                        // timeouts, retries, rate limit, redacted logging
  now: () => Date;
};

export interface ShippingProviderAdapter {
  readonly definition: ProviderDefinition;          // code, name, mode, credential + settings schema
  getCapabilities(ctx?: ProviderContext): Promise<ProviderCapabilities>; // static, refined per connection if documented
  testConnection(ctx: ProviderContext): Promise<ProviderResult<ConnectionCheck>>;
  getLocations(ctx: ProviderContext): Promise<ProviderResult<ProviderLocations>>;      // wilayas, communes, stop desks, flags
  getRates(ctx: ProviderContext, req: RateRequest): Promise<ProviderResult<ProviderRate[]>>;
  createShipment(ctx: ProviderContext, req: CreateShipmentRequest): Promise<ProviderResult<CreatedShipment>>;
  findShipmentByReference?(ctx: ProviderContext, reference: string): Promise<ProviderResult<CreatedShipment | null>>;
  cancelShipment(ctx: ProviderContext, ref: ShipmentRef): Promise<ProviderResult<void>>;
  trackShipment(ctx: ProviderContext, refs: readonly ShipmentRef[]): Promise<ProviderResult<NormalizedShipmentEvent[]>>;
  getShippingLabel(ctx: ProviderContext, ref: ShipmentRef): Promise<ProviderResult<ShippingLabel>>;
  handleWebhook(ctx: ProviderContext, req: RawWebhookRequest): Promise<ProviderResult<WebhookOutcome>>;
    // verifies signature/handshake as documented, returns normalized events (+ optional handshake response)
  mapStatus(raw: string): NormalizedShipmentStatus | null;  // unknown → null: kept raw, admin alert
}
```

Every operation an adapter does not support returns `{ ok: false, error: {
kind: 'unsupported' } }` (a base class provides this); `ShippingService`
checks capabilities first so callers get a clear message ("this provider
does not offer labels") instead of an exception. Adapters own
authentication, payload transformation, response normalisation, error
mapping and status mapping, and contain only what the provider's official docs
state.

`ShippingService` (the only API Orders/Checkout see):
`deliveryOptions(destination, parcel)`, `quote(choice, destination, parcel)`,
`requestShipment(orderId, actor)`, `cancelShipment(shipmentId, actor)`,
`recordManualShipment(orderId, input, actor)`, `updateManualStatus(...)`,
`label(shipmentId)`, `ingestEvents(connectionId, events, source)`.

### 8.4 Shipment lifecycle (independent of order status)

| Shipment status | Meaning | Order effect |
| --- | --- | --- |
| `pending_creation` | row written, provider call not yet confirmed | none |
| `creation_failed` | provider refused (validation/auth/rejected) | none; error shown, retry allowed |
| `creation_unknown` | timeout/network after sending | none; **no automatic retry** unless `findShipmentByReference` resolves it; else staff reconcile |
| `created` | provider registered it (tracking, label) | T5 |
| `handed_over` | picked up / dropped at carrier | T8 (stock commit) |
| `in_transit` | moving | — |
| `out_for_delivery` | with courier | T9 |
| `delivery_failed` | attempt failed | T11 |
| `delivered` | delivered, COD collected by carrier | T10 |
| `returning` | going back to the store | T13 |
| `returned_to_sender` | carrier says back at store | none (staff reception does T14) |
| `cancelled` | cancelled at provider (or manual) | T7 if order `ready_to_ship` |

Each normalized event → `shipment_events` (`status`, `raw_status`,
`occurred_at`, `source` `webhook | poll | manual`, sanitised payload), unique
`(shipment_id, status, occurred_at)`.

### 8.5 Safe shipment creation (no duplicates, no stock damage)

1. Transaction A: check order (`confirmed | preparing`), no live shipment,
   connection `connected`, destination mapped, method enabled; insert
   shipment `pending_creation` with `idempotency_key =
   shipment:<orderId>:<n>` and the request snapshot; enqueue outbox
   `shipment.create`. **No stock change** (stock is committed only at T8).
2. Outbox handler (outside any transaction) calls `createShipment` with the
   key/reference.
3. Transaction B: on success → `created` + tracking + label ref → T5. On
   `validation | auth_failed | rejected` → `creation_failed`, `last_error`,
   admin alert, order unchanged, reservations unchanged. On `temporary |
   rate_limited` → outbox retry with back-off (same key). On timeout →
   `creation_unknown`; if the adapter supports `findShipmentByReference`, a
   reconcile step looks it up before any retry; otherwise staff decide
   ("found it at the provider: enter tracking" or "mark failed").
4. Retrying after `creation_failed` makes a new attempt `n+1` only after the
   previous one is terminal; the partial unique index forbids two live
   shipments.
5. Cancelling: provider cancel first (if supported and allowed by status);
   only on success → shipment `cancelled` → T7 → release.

### 8.6 Locations, rates and checkout options

**Three data sources, always labelled** (`source` on mappings, stop desks and
rates; shown as a badge in admin):

| Source | When | Freshness |
| --- | --- | --- |
| `provider_api` / `api_sync` | the provider's documented API offers locations / rates for the merchant's account | rates expire after `rateMaxAgeHours` and are hidden until the next successful sync |
| `provider_file` | the provider supplies an official file (tariff grid, coverage list) and the owner imports it | does not expire by age; the import date is shown; replaced by the next import |
| `manual` | the owner types coverage and prices (any provider, including manual-only carriers) | does not expire; owner responsibility |

Rules:
- **Internal normalized dataset** (§10) is the anchor: customers pick from it,
  provider data is mapped onto it. A provider location that matches no
  internal record is flagged for review, never auto-created.
- **Location sync** per connection (`getLocations` when supported; schedule +
  "sync now"; one `shipping_sync_runs` row): map by official code when the
  provider uses them (`confirmed`), otherwise name **suggestions** that staff
  confirm; stop desks upserted.
- **Rate sync** (`getRates` when supported) per the merchant's account,
  destination, weight band and method → `shipping_rates` (`api_sync`,
  `synced_at`, `stale_after`). A rate's wilaya comes from its official code
  or the connection's confirmed wilaya mapping, never by guess. The customer
  fee of a synchronised rate is the provider's price (no markup setting
  yet); a rate typed by hand for the same scope wins over the provider's.
  Freshness is checked when rates are read, against the *current*
  `rateMaxAgeHours` (`stale_after` is informative), so changing the setting
  applies at once.
- **Last valid data survives failures**: a sync reads everything from the
  provider first, validates it, then replaces that connection's rows of that
  source in **one transaction**. Any error → run `failed` (or `partial` for
  documented per-item rejects), previous rows untouched, admin alert. Entries
  missing from a successful full sync are deactivated, not deleted.
- **File import** (`trigger = file_import`): the parser for a provider's
  official file format is written only after that file format is reviewed
  (part of the provider's P0); a generic NUVORA CSV template (our own format,
  documented in the admin) works for any provider meanwhile. Dry-run preview
  with errors per line before applying; same all-or-nothing replace.
- **Never invented**: no default price, no "serves all wilayas" assumption.
  A destination is offered for a connection only with an explicit deliverable
  mapping **and** a non-stale rate for the method and weight band.
- **Delivery options** (`GET /checkout/delivery-options`) from local tables
  only: connection `connected` (or manual), method enabled, destination
  deliverable, valid rate. Stale API rates are dropped (admin alert listing
  affected connections). No option at all → "delivery is not available to
  this commune yet" + contact link; the order can't be placed.
- **Customer choice**: `customerSelectsProvider = false` → the routing rules
  (`shipping_rules`, then the default connection) pick one connection per
  method and the customer chooses only home vs stop desk; `true` → the
  customer sees each available provider × method with its fee. The choice is
  re-validated when the order is placed.
- **Snapshot**: fee, cost, provider, method, weight and its source, rate id and
  sync time stored in `orders.shipping_quote`; later rate changes never touch
  the order.

### 8.7 Parcel weight

Weight per line = variant `weight_grams` or `shipping.defaultParcelWeightGrams`
(flag `order_items.weight_is_default`). Shipment `weight_source` =
`variants | default | mixed | manual` (staff may override at shipment time).
Admin shows a "default weight used" badge on the order and shipment.

### 8.8 Owner experience — Settings → Shipping Providers

- **Catalogue**: supported providers (from registry) with mode, methods,
  capabilities, "docs reviewed" date; Manual always listed.
- **Connect**: provider-specific credential form (secret fields masked,
  write-only), settings, enabled methods → save encrypted → **Test** →
  status.
- **Per connection**: enable/disable, set default, edit methods/settings,
  rotate credentials, sync now (locations/rates), sync history (runs with
  counts and errors), recent errors (`integration_logs` summaries), unmapped
  communes, disconnect (confirmation dialog explains history is kept).
- **Store-level**: customer provider selection on/off, default connection,
  default parcel weight, rate max age and stale policy.
- Permissions: viewing `shipping.read`; operations and rates `shipping.manage`;
  credentials connect/rotate/disconnect `integrations.manage`. All changes audited.

### 8.9 Webhooks and polling

- Endpoint per connection: `POST /webhooks/shipping/:connectionId` (and `GET`
  only if a provider documents a handshake). If the provider lets the owner
  choose the URL and offers no signature, the URL carries a random token
  (`/:connectionId/:token`, hash stored) — our own mechanism, not a provider claim.
- Raw body kept; `handleWebhook` verifies as documented; stored in
  `webhook_events` (`signature_ok`, dedup `(source, external_id)`); invalid →
  not processed, alert. Processing is async through the outbox; replay window
  enforced when the provider sends a timestamp; event dedup by unique key.
- Polling for non-terminal shipments when `trackShipment` is supported,
  respecting documented rate limits (`next_poll_at`).

### 8.10 Initial provider catalogue

The catalogue is code (`shipping/catalogue.ts`) seeded into
`delivery_providers`. **Every entry is usable in manual mode immediately.** API
adapters are written per **API family**, not per company: one adapter serves
every provider of a family, each provider row carrying its own host
(`base_url`) and its own credentials on the owner's connection.

What the research for this revision found (27 Nov 2026): **no official public
API documentation for any listed company**. Yalidine's developer docs exist
but sit behind an account sign-in. Everything below except that comes from
third-party integrator documentation (DZBuild guides), so it is a **lead to
verify in the provider's P0 review**, not a fact the code may rely on.

| Provider | Priority | Probable family (unverified) | Lead | Status |
| --- | --- | --- | --- | --- |
| Yalidine Express | 1 | own API | official developer docs at yalidine.app (sign-in required) | `docs_pending` |
| ZR Express | 1 | own API, two generations (legacy Procolis, newer platform) | [DZBuild guide](https://dzbuild.com/docs/couriers/zr-express) | `docs_pending` |
| Maystro Delivery | 1 | own API, token auth | [DZBuild guide](https://dzbuild.com/docs/couriers/maystro) | `docs_pending` |
| NOEST Express | 1 | own API (not EcoTrack), token + account id, strict rate limits | [DZBuild guide](https://help.dzbuild.com/en/articles/16345660-noest-express) | `docs_pending` |
| Guepex | 1 | unknown; may share Yalidine's platform — **not confirmed** | none found | `listed` |
| EMS Champion Post | 1 | no public API found (MYEMS web platform) | [ems.dz](https://www.ems.dz/en/) | `listed` (manual) |
| Yalitec | 2 | unknown; may relate to Yalidine — **not confirmed** | none found | `listed` |
| Abex Express | 2 | Procolis-style API like legacy ZR (per DZBuild) | [DZBuild guide](https://dzbuild.com/docs/couriers/zr-express) | `listed` |
| DHD Express | 2 | EcoTrack family, own host | [DZBuild EcoTrack guide](https://dzbuild.com/docs/couriers/ecotrack) | `listed` |
| Conexlog | 2 | EcoTrack family, own host | same | `listed` |
| Rex Livraison | 2 | EcoTrack family | same | `listed` |
| Speed Delivery | 2 | EcoTrack family | same | `listed` |
| E.COM Delivery, Zimou Express, Leopard Express, Colilog Express, Flash Delivery, Easy & Speed, We Can Services | 2 | unknown — no API lead found | none | `listed` (manual) |

**EcoTrack**: a shared delivery-management platform; per DZBuild, more than 80
Algerian carriers run on it, each on its own host (mostly `*.ecotrack.dz`),
with one API token per merchant account. No official EcoTrack API
documentation was found publicly. Design consequence: one `ecotrack` family
adapter + one catalogue row per EcoTrack carrier (host in `base_url`) + an
"other EcoTrack carrier" entry where the owner enters the host. Owner-entered
hosts are restricted: `https` only, public DNS, private/loopback addresses
refused (SSRF guard), host shown in audit.

**Aggregators** (unified APIs covering several carriers, e.g. DZBuild's
dzship, Dolivroo) exist. Using one is an `aggregator` adapter and needs the
same P0 review plus your decision on terms, data sharing and reliability; none
is assumed.

**Prioritisation of P0/P1 work**: a provider moves up when (1) official
documentation is obtained and (2) test credentials exist. Proposed order once
both are available: Yalidine → ZR Express → Maystro → NOEST → EcoTrack family
(DHD, Conexlog, Rex, Speed, then others on demand) → Guepex/Yalitec (after
confirming whether they share Yalidine's platform) → others. EMS Champion Post
stays manual unless EMS provides integration docs.

Adding a provider later = a catalogue entry (and, if it has an API, an adapter
or a new row for an existing family). Orders, Checkout and the schema do not
change.

---

## 9. Checkout and order creation

```ts
type CheckoutSource =
  | { type: 'cart' }
  | { type: 'items'; items: { variantId: string; quantity: number }[] };   // Buy Now, 1..10
type ShippingChoice = { mode: 'home' | 'stop_desk'; connectionId?: string; stopDeskId?: string };
type PlaceOrderRequest = {
  source: CheckoutSource; locale: 'ar' | 'fr' | 'en';
  customer: { fullName: string; phone: string; phoneAlt?: string; email?: string };
  destination: { wilayaId: number; communeId: number; addressLine?: string };
  shipping: ShippingChoice;
  note?: string; expectedTotal: string; quoteToken: string;   // signed quote id + time (anti-bot min delay)
  attribution?: AttributionTouches; consent?: { marketing: boolean; ads: boolean };
  website?: string;                                           // honeypot
};
```

`OrderCreationService.create`:
1. Resolve lines (cart: caller's active cart, refuse lines with issues; Buy
   Now: given items, cart untouched).
2. `PricingService.quote` (tiers, weight with default flag, `ShippingService.quote`
   from local rates) — never client prices; `total ≠ expectedTotal` →
   `409 price_changed` with the new quote.
3. Validate destination, method, connection availability, phone, name.
4. One transaction: upsert `customers` by phone; `next_order_number()`; order
   + items snapshots + `shipping_quote`; `reserve` per line in variant-id
   order (`409 out_of_stock` without counts); COD payment; history T1;
   attribution; `ip_hash` (if `privacy.storeIpHash`); risk assessment (holds);
   cart `converted` (cart source only); access token hash; outbox
   `notification.send`, `phone_verification.start` (if mode requires),
   `auto_confirmation.evaluate`.
5. `201 { orderNumber, accessToken, status, total, codAmount, shipping, nextStep }`.

Implemented in `modules/orders/order-creation.service.ts` (B3). The API
layer resolves the caller's cart id and passes the actor (guest, signed-in
customer, staff), IP and user agent; the body never sets prices, actor or
account. Notes:
- a cart order is refused with `409 cart_changed` (and the current cart)
  when any line is unavailable or reduced; `409 empty_cart` when empty;
- order snapshot names are the French geography names (labels), titles in
  the order locale; `list_price` is the variant price before tiers;
- the customer row keeps its first name; `customer_risk_profiles.total_orders`
  is incremented;
- outbox `notification.send` always, `phone_verification.start` only in
  `required_for_risk` mode at or above the threshold, and
  `auto_confirmation.evaluate` only when auto-confirmation is enabled. Their
  handlers arrive with C4, C6 and C7; until then the worker retries those
  messages and finally marks them dead;
- ad attribution and consent are stored by G1.

Idempotency: `Idempotency-Key` required; replay identical; different body
`422`; in flight `409`; 24 h. Duplicate guard: same phone + same variants in
10 minutes returns the existing order.

## 10. Geography dataset

- One verified official source (open decision, §20.1): official wilaya codes,
  ONS commune codes, AR/FR names (EN optional), recorded `source_version`.
- Stored as `packages/database/data/geo/<version>.json`; importer upserts by
  code, deactivates removed entries, never deletes; validates commune ⇄ wilaya.
- Provider mappings are separate (`provider_location_mappings`), synced per
  connection. Checkout never depends on a live provider API.

## 11. Inventory lifecycle (agreed)

| Moment | Effect |
| --- | --- |
| Order created (T1) | reserve |
| Confirmed (T2) | keep reservation |
| Shipment `created` (T5) | none |
| Shipment creation fails / unknown | none — reservation unchanged, order unchanged |
| Handover to carrier (T8) | **commit**: on-hand and reserved drop, `sale` movement |
| Cancelled before handover (T3/T6/T7) | release |
| Returned (T14/T15) | nothing until inspection **and approval** |
| Return approved | per line: `sellable` → `return_restock` +qty at `MAIN`; `damaged` → +qty at `DAMAGED`; `missing` → no movement, write-off note |

Return flow: `received` (staff, `orders.write`) → `inspected` (per-line
condition, `orders.write`) → `approved` (`inventory.adjust`, may be the same
person) → movements written → `restocked` / `written_off`. Consistency checks
in tests: after every scenario `reserved == sum(active reservations)` per variant.

## 12. Risk scoring (fraud review)

Unchanged from revision 1: rules in `risk_rules` (weights/params editable in
admin), explainable reasons `{key, weight, evidence, messageKey}`, levels
`low < 30 ≤ medium < 60 ≤ high`, ruleset version hash. Rules:
`watchlisted`, `repeated_refusals`, `burst_orders` (by phone and by `ip_hash`),
`duplicate_order`, `cancel_history`, `high_value_new_customer`,
`landline_only`, `weak_address`, `name_suspicious`, `trusted_customer`,
`manual_override`. High → `manual_review` hold; nothing is rejected
automatically.

Implemented in `modules/risk` (B2): a pure engine (`risk-engine.ts`) and
`RiskService` (context loader, `assess`, `record`). Default rules are
inserted at start-up when missing and never overwrite staff edits; a
malformed parameter falls back to its default. Seeded thresholds: refusals
≥ 2 (40), burst ≥ 3 orders by phone or ≥ 5 by IP hash in 60 min (30),
open order from the same phone within 24 h (20), cancellations ≥ 3 (15),
first order ≥ 20 000 DA (20), landline without a mobile (15), home address
under 10 characters (10), name with under 3 letters, digits or a character
repeated more than 3 times (10), ≥ 3 delivered and no refusal (−30),
watchlist (60). Score floored at 0. Holds: `block_cod` for a watchlist
entry of that severity or a staff "blocked" override, else `high_risk` at
high level; a staff "trusted" override scores 0 but keeps the reasons. The
ruleset version is a hash of the active rules' keys, weights, parameters,
activation and versions.

## 13. Guest access and customer tracking

- Access token returned once, stored by the web in an httpOnly cookie
  `nv_order_<number>`; never in a URL. `GET /order-access/:orderNumber`
  (`x-order-token`). Signed-in owners read without a token.
- `POST /track { orderNumber, phone }` → limited view: order status, shipment
  status timeline (normalized labels in AR/FR/EN), carrier name, tracking
  number and the carrier's public tracking link when known, wilaya, masked
  phone, items, totals. Identical responses for unknown order and wrong phone;
  5 failures per order number/hour, 20 per IP hash/hour → 429.

## 14. Notifications

`NotificationService.emit` → outbox → rules/templates per locale → messages
with `dedup_key` → channel transport. Channels behind interfaces:
`EmailTransport` (existing), `SmsTransport`, `WhatsAppTransport`; SMS/WhatsApp
transports exist only as interfaces plus a `log` transport for development.
**No SMS or WhatsApp is sent until a provider is selected, reviewed,
connected and the channel enabled in settings**; until then those messages are
stored `skipped_no_provider` (e-mail still works). WhatsApp only through an
approved provider and approved templates. Templates `ar | fr | en`, Arabic
`dir="rtl"`, SMS segment counter (UCS-2 for Arabic), Algiers time, locale
number formats.

## 15. COD payments

T1 `pending` → T10 `collected` / T13 `failed` / cancel `cancelled` / T15
refund recorded. Payout reconciliation (CSV first; API only if a provider's
docs offer it) → `settled`, `payment_status = paid`.

## 16. Back office

Orders list (filters, tabs, bulk shipment requests, export), detail
(timeline merging status history, call attempts, notes, shipment events;
risk reasons; default-weight badge; `allowedActions` from the server), edit,
confirmation queue, returns (receive → inspect → approve), Settings:
Confirmation, Phone verification, Auto-confirmation, Shipping Providers (§8.8),
Notifications, Privacy, Risk rules & watchlist.

## 17. Customer account orders

`GET /customer/me/orders` (exists) + detail + cancel; account order page with
the same tracking timeline. Guest orders are not linked to accounts by phone.

## 18. Security and failure handling

- **Never trust the client**: prices, fees, totals, stock, risk, statuses, availability server-side.
- **Credentials**: AES-256-GCM (`SecretBox`, random 96-bit IV, AAD =
  credential id + provider code, versioned keys from env, re-encrypt command);
  write-only in the API (masked `••••3fa9`); decrypted only inside a provider
  call; never logged; `integration_logs` store redacted request/response
  (credential fields, phone, address, names removed by a shared redactor);
  disconnect destroys the ciphertext.
- **Webhooks**: documented signature verification, our URL token where
  applicable, raw body, replay window, dedup, async processing, invalid →
  alert.
- **Idempotency**: checkout (`Idempotency-Key`), shipment create (key per
  attempt, partial unique index), transitions (`expectedVersion`), events
  (unique key), outbox dedup keys.
- **No HTTP inside transactions**; outbox retries with back-off; dead letters
  raise admin alerts; unknown outcomes stop automatic retries.
- **Rate limits**: checkout, phone codes, tracking (DB-backed counters for
  tracking); throttler storage moves to Redis before running several
  instances.
- **CSRF** on all cookie-authenticated writes; **permissions** on every admin
  route; customers only their own orders; guests only with token or
  number + phone.
- **Privacy**: `ip_hash` (keyed HMAC) only when `privacy.storeIpHash`;
  retention job nulls `ip_hash`/`user_agent` after the configured days;
  phones/addresses masked in tracking and logs; exports audited.
- **Audit actions** (added to `AUDIT_ACTIONS`): `order.created`,
  `order.status_changed`, `order.edited`, `order.note_added`,
  `order.call_recorded`, `order.exported`, `order.lookup_locked`,
  `shipping.connection_created`, `shipping.connection_tested`,
  `shipping.connection_updated`, `shipping.credentials_rotated`,
  `shipping.connection_disconnected`, `shipping.default_changed`,
  `shipping.sync_started`, `shipment.requested`, `shipment.manual_recorded`,
  `shipment.cancelled`, `shipment.reconciled`, `settings.updated`,
  `risk.override_set`, `watchlist.added`, `watchlist.lifted`,
  `return.received`, `return.inspected`, `return.approved`.
- **DB guarantees**: status CHECKs, money ≥ 0, `cod_amount ≤ total`, phone
  format, append-only history, one live shipment per order, one active code
  per order, `reserved ≤ on_hand` (existing).

## 19. Testing strategy

- **Unit**: transition table (every from × action × actor), shipment status
  table, pricing (tiers, default weight flag, free shipping), risk rules,
  settings schemas, SecretBox (tamper, AAD, rotation), redactor, phone code,
  template rendering (RTL, SMS segments).
- **Provider contract suite** (`shipping/core/testing/provider-contract.ts`)
  every adapter must pass. Two **mock providers** with different capability
  sets (`mock-full`: all operations, webhooks with HMAC; `mock-minimal`: no
  labels, no cancel, no webhooks, polling only, manual rates) plus the manual
  adapter. Tests prove: unsupported operations return `unsupported` and the
  UI/API say so; checkout lists only what each provider supports for the
  destination; customer selection on/off; stale API rates hidden until a
  successful sync; a failed sync keeps the previous data; file import dry-run
  and all-or-nothing apply; a manual connection for a catalogue provider
  serves only the communes and prices the owner entered; an EcoTrack-family
  mock with two hosts proves one adapter serves several providers; a private
  IP as custom host is refused.
- **E2E (Postgres, existing harness)**: Buy Now vs cart; price change;
  idempotent replay; **last unit race**; cancel releases; handover commits
  once (including skipped states); shipment create failure leaves order,
  reservations and stock unchanged; timeout → `creation_unknown`, no
  duplicate; retry after failure creates attempt 2, never two live shipments;
  disconnect keeps shipments readable; webhook valid/invalid/duplicate/out of
  order; tracking enumeration and lockout; returns restock only after approval;
  call queue locks; expiry and max attempts from settings; no SMS/WhatsApp
  sent without provider (`skipped_no_provider`); IP stored only as hash and
  purged after retention; permissions and audit rows.
- **Invariant check** after each inventory e2e: `reserved` equals the sum of
  active reservations, `on_hand` equals the sum of movements.
- **Web (Vitest)**: checkout in 3 locales/RTL, provider choice on/off,
  unavailable destination, order/tracking pages, shipping settings forms
  (secret fields write-only, unsupported actions disabled with reason).
- Real provider tests only after docs + test credentials, behind an env flag.

## 20. Decisions and external documentation

Settled: provider catalogue and priorities (§8.10); provider data first with
file/manual fallback (§8.6); expiry 72 h, awaiting confirmation only (§7);
no SMS, no WhatsApp for now; default weight 1000 g; rate freshness 7 days,
stale hidden; IP hash retention 90 days when hashing is on; auto-confirmation
off; manual shipping in the first release.

Still open (none blocks the provider-independent work):
1. **Internal geography anchor** (task A1): which official list of wilaya and
   commune codes to import as NUVORA's normalized records (e.g. the ONS
   commune codification). Provider lists are mapped onto it, so it must not
   itself come from one carrier. Checkout cannot go live without it.
2. Maximum call attempts default (proposed 4; configurable either way).
3. Payout CSV sample per carrier you use (task F2).

External documentation, needed only by the matching provider task:
- Each provider's official API docs **and test credentials** (Yalidine: sign
  in to its developer docs in the browser pane, or export them; others: ask
  each company's merchant support).
- Official tariff/coverage file samples for providers without APIs.
- EcoTrack: official API documentation from EcoTrack or one of its carriers.
- Later: SMS gateway docs, WhatsApp provider docs and approved templates;
  Meta Conversions API / TikTok Events API docs.
