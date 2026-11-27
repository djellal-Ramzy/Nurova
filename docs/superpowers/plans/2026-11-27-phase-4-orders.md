# Phase 4 — Orders Implementation Plan (revision 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: awaiting final approval. Do not start.** Revision 3: provider catalogue, provider-supplied vs file/manual data, settled defaults.

**Goal:** Production-quality order lifecycle for NUVORA with a provider-independent shipping layer: Buy Now and cart checkout through one creation service, state machine with append-only history, confirmation (call queue, phone verification, auto policy kept separate), guest access and tracking, notifications behind provider interfaces, risk review, COD, direct/aggregator/manual shipping, returns with inspection and approval, back office, customer orders, attribution.

**Architecture:** Spec §3. Orders/Checkout talk only to `ShippingService`; adapters live in `shipping/providers/<code>/` behind `ShippingProviderAdapter` and the registry; all side effects through the transactional outbox; all configurable values through `SettingsService`.

**Tech Stack:** NestJS 12, Prisma 6 / PostgreSQL 16, Next.js 16 (read `apps/web/AGENTS.md` and `node_modules/next/dist/docs/` before web tasks), Vitest, pnpm + turbo.

**Spec:** `docs/superpowers/specs/2026-11-27-phase-4-orders-design.md` (revision 3)

## Global Constraints

- Reuse existing models and services (spec §1, §5.1); new tables only where §5 says "new": `order_lookup_attempts`, `confirmation_challenges`, `shipping_sync_runs`.
- Migrations additive, `rollback.sql` each, numbered in landing order from `0021`; never reset, truncate or delete data; CHECKs on existing tables `NOT VALID` then `VALIDATE`.
- No `storeId` / `tenantId`.
- Money `Decimal(12,2)` DZD; decimal strings in contracts.
- Statuses: `text` + CHECK + TypeScript union.
- Only `OrderTransitionService` writes `orders.status`; only `OrderCreationService` creates orders; only `InventoryService` touches stock; no outbound HTTP inside a DB transaction.
- No configurable value hardcoded: read it from `SettingsService` (spec §4).
- No provider endpoint, field, auth method, status or limit coded without that provider's reviewed docs (task P0) and test credentials. No SMS/WhatsApp is ever sent before a provider is selected, reviewed, connected and enabled.
- Secrets never in responses, logs or `integration_logs`; IPs stored only as keyed hash.
- AR (default) / FR / EN copy; Arabic RTL.
- **After every task:** run `pnpm --filter @nuvora/api test`, `test:e2e`, `lint`, `check-types` (and the web equivalents for web tasks); report any failing or flaky test with its output instead of skipping it; then one commit for that task only (conventional message + attribution line). Never stage the unrelated storefront design files. No merge, no push.

## Review Focus

1. Two buyers, last unit, same second → one order, the other `409 out_of_stock`, no leaked reservation. (B3)
2. Double submit of "Place order" → one order, identical replayed response. (B4)
3. Provider times out after receiving a create request → `creation_unknown`, no automatic duplicate, stock and reservations untouched. (E1)
4. Carrier reports `delivered` while the order is `ready_to_ship`, or the same event twice → stock committed exactly once. (E3)
5. Wrong phone vs unknown order on tracking → identical responses; lockout after 5. (C2)

---

## Milestone A — Foundations

### A1 Geography dataset
**Blocked on:** official source choice (spec §20.1).
- **Scope:** `packages/database/data/geo/<version>.json`, `scripts/geo-import.ts`, script `geo:import`; geo API returns `nameEn`.
- **DB:** migration `geo_dataset` (`name_en`, `name_normalized`, `source_version`).
- **Tests:** `imports all rows`, `re-run is a no-op`, `removed commune deactivated not deleted`, `commune/wilaya mismatch fails`.
- **Acceptance:** counts equal the source; address book works.
- **Commit:** `feat(db): official wilaya and commune dataset`

### A2 SecretBox and credential storage
- **Scope:** `integrations/secret-box.ts` (`seal(value, aad)`, `open(sealed, aad)`), `IntegrationCredentialService` (`save`, `rotate`, `destroy`, `masked`, internal `reveal`), env `INTEGRATIONS_ENCRYPTION_KEYS` + `INTEGRATIONS_ENCRYPTION_ACTIVE_KEY` (required in production), `reencrypt-credentials` script, shared `redact()` for logs.
- **DB:** none.
- **Tests:** `round trip`, `tamper throws`, `wrong AAD throws`, `old key opens after rotation`, `destroy leaves no ciphertext`, `production without key refuses to boot`, `redact removes credential fields, phones, addresses`.
- **Commit:** `feat(integrations): encrypted credential storage`

### A3 Settings service
- **Scope:** `settings/settings.service.ts` (`get<N>(ns)`, `update(ns, value, actor)`), schemas and defaults for `confirmation`, `phone_verification`, `auto_confirmation`, `shipping`, `privacy`, `notifications` (spec §4); `GET/PUT /settings/:namespace` (`settings.read/write`), audit `settings.updated`.
- **DB:** none (uses `store_settings`).
- **Tests:** `defaults when unset`, `invalid value → 400 with field errors`, `update audited with before/after`, `phone_verification cannot be enabled without an SMS/WhatsApp connection`, `permissions`.
- **Commit:** `feat(settings): typed store settings`

### A4 Outbox worker
- **Scope:** `OutboxService.enqueue(tx, …)`, `OutboxWorker` (`SKIP LOCKED`, `locked_until`, back-off 1/5/15/60/240 min, dead letter + admin alert), `@OutboxHandler(topic)` registry, env `OUTBOX_INTERVAL_SECONDS`, maintenance purge of `done` rows after 14 days.
- **Tests (e2e):** `rolled-back enqueue never runs`, `two workers never share a row`, `back-off then dead`, `dedup key once`.
- **Commit:** `feat(outbox): transactional outbox worker`

### A5 Order lifecycle schema, state machine, privacy
- **Scope:** migrations `settings_and_locations` (DAMAGED, RETURNS_QC rows) and `order_lifecycle` (spec §5.2); `orders/state-machine/transitions.ts` (T1–T15); `OrderTransitionService.apply(tx, {orderId, action, actor, reasonCode?, comment?, expectedVersion?, metadata?})` incl. forward catch-up for skipped states; `allowedActions(order, actor)`; `PrivacyHasher.ipHash(ip)` (HMAC, IPv6 /64, env `PRIVACY_HASH_KEY`); retention job in `MaintenanceService` (settings `privacy.*`).
- **Tests:** unit `every (from, action, actor) outside the table refused`, `allowedActions respects permissions`; e2e `cancel releases + voids payment`, `skip to delivered commits once`, `concurrent transitions: one 409 stale_order`, `history UPDATE raises`, `ip stored only as hash`, `hash nulled after retention days`.
- **Commit:** `feat(orders): order state machine, history and privacy`

## Milestone S — Shipping integration layer

### S1 Provider registry, catalogue, adapter contract, mocks
- **Scope:** `shipping/core/provider-adapter.ts` (spec §8.3 types), `BaseProviderAdapter` (`unsupported` defaults), `ProviderRegistry` (adapters by API family), `shipping/catalogue.ts` with the spec §8.10 entries (name, family, priority, catalogue status, website; no endpoint data) + boot upsert of `delivery_providers` (`is_supported`, `catalogue_status`), `ProviderHttpClient` (timeout, retry 429/5xx, per-connection rate limit, redacted `integration_logs`, SSRF guard for owner-entered hosts), `ManualProviderAdapter`, test-only `MockFullProvider`, `MockMinimalProvider`, `MockFamilyProvider` (one adapter, two hosts), contract suite `shipping/core/testing/provider-contract.ts`.
- **DB:** migration `shipping_integration` (spec §5.2: providers, connections, mappings, stop desks, rates, shipments, webhook_events, `shipping_sync_runs`).
- **Tests:** `manual + all mocks pass the contract suite`, `unsupported operation returns kind unsupported`, `every catalogue entry is seeded and usable in manual mode`, `family adapter routes each provider to its own host`, `private/loopback host refused`, `provider removed from code keeps its row with is_supported=false`, `unknown raw status maps to null and alerts`, `logs contain no credential or phone`.
- **Commit:** `feat(shipping): provider registry, catalogue, adapter contract and mocks`

### S2 Shipping connections
- **Scope:** `GET /shipping/providers` (catalogue + capabilities), `POST /shipping/connections`, `GET /shipping/connections[/:id]`, `PATCH` (enable/disable, methods, settings), `POST /:id/test`, `POST /:id/rotate-credentials`, `POST /:id/default`, `POST /:id/disconnect` (destroys credential, keeps row); permissions per spec §8.8; audits.
- **Tests (e2e):** `responses never contain secrets`, `test sets connected/failing + last_error`, `manual connection needs no credentials`, `disconnect keeps shipments readable`, `one default at a time`, `shipping.manage cannot rotate credentials`, `capabilities_snapshot stored when the adapter refines them`.
- **Commit:** `feat(shipping): owner-managed provider connections`

### S3 Location synchronisation and mapping
- **Scope:** `shipping.sync.locations` outbox job (manual + schedule), `shipping_sync_runs` recording, code mapping auto-confirmed, name suggestions, stop desk upsert/deactivate; `GET /shipping/connections/:id/mappings?status=`, `PATCH /shipping/mappings/:id`, `GET /shipping/connections/:id/sync-runs`; unmapped alert.
- **Rules:** fetch + validate everything first, then replace that connection's `provider_api` rows in one transaction; entries missing from a full successful sync deactivated, never deleted; provider locations matching no internal record flagged, never created.
- **Tests (e2e, mocks):** `code match confirmed`, `name match only suggested`, `rejected mapping hides commune`, `sync idempotent`, `failed sync → run failed, previous mappings and stop desks unchanged`, `unknown provider location flagged not created`, `last successful run exposed per connection`, `provider without getLocations → unsupported, manual coverage still possible`.
- **Commit:** `feat(shipping): location synchronisation and mapping`

### S4 Rates: manual entry and synchronisation
- **Scope:** rates CRUD (`shipping.manage`, `source = manual`), routing rules CRUD, `shipping.sync.rates` job (per account, destination, weight band, method, when supported) with `stale_after = synced_at + shipping.rateMaxAgeHours`; same fetch-validate-replace rule as S3.
- **Tests:** `manual rates never stale`, `synced rate stale after max age and excluded from checkout`, `excluded again only until the next successful sync`, `failed rate sync keeps previous rates`, `provider without getRates requires manual or file rates`, `sync run recorded`.
- **Commit:** `feat(shipping): manual and synchronised shipping rates`

### S5 Coverage and rate file import
- **Scope:** NUVORA CSV template (documented in admin) for coverage (communes served, home/stop desk) and rates (wilaya/commune × method × weight band × fee [× carrier cost]); `POST /shipping/connections/:id/imports?kind=coverage|rates&dryRun=true` → per-line errors preview, then apply (`source = provider_file`, `trigger = file_import`, all-or-nothing replace of that connection's file rows); parser hook for a provider's own official format, added only in that provider's P1.
- **Tests:** `dry run writes nothing`, `one bad line rejects the whole apply`, `apply replaces only provider_file rows of that connection`, `manual and api rows untouched`, `unknown commune code reported`, `import recorded in sync runs with file name`.
- **Commit:** `feat(shipping): coverage and rate file import`

### S6 Delivery options and provider selection
- **Scope:** `ShippingService.deliveryOptions(destination, parcel)` and `quote(choice, …)` from local data only; `GET /checkout/delivery-options`; customer selection on/off; routing rules then default connection; weight with default flag; a destination is offered only with a deliverable mapping and a non-stale rate.
- **Tests:** `no provider HTTP during options (spy)`, `selection off → one option per method`, `selection on → each available provider × method`, `commune without mapping never offered (no all-wilayas assumption)`, `stale api rate excluded, manual/file rate kept`, `method disabled on connection excluded`, `no option → unavailable response`, `default weight flagged`.
- **Commit:** `feat(shipping): delivery options and customer provider choice`

### S7 Settings → Shipping Providers (web)
- **Scope:** `/[lang]/admin/settings/shipping` — catalogue with catalogue status and family, connect (API when an adapter exists, otherwise manual) with a form generated from the credential schema (secret fields write-only), test, enable/disable, default, methods, sync now, last successful sync and history, errors, mapping review, coverage and rates with source badges (provider / file / manual), file import with preview, store-level options (customer selection, default weight, rate max age), disconnect dialog.
- **Tests (Vitest):** `secret inputs never prefilled`, `unsupported operations disabled with a reason`, `source badge per row`, `import preview shows line errors`, `disconnect explains history is kept`, `RTL in ar`.
- **Commit:** `feat(web): shipping provider settings`

## Milestone B — Checkout

### B1 Pricing service
- **Scope:** `pricing/pricing.service.ts` — `priceLines(lines)` (price, best tier, weight + `weightIsDefault`), `quote(lines, shippingChoice, destination)` (uses S6); `CartViewService` uses `priceLines`.
- **Tests:** `tier from min qty`, `best tier wins`, `inactive tier ignored`, `free shipping threshold`, `cart total equals quote subtotal`, `default weight used and flagged`.
- **Commit:** `feat(pricing): shared pricing for cart and checkout`

### B2 Risk engine
- **Scope:** pure `assess(context, rules)`, context loader (incl. `ip_hash` bursts), default `risk_rules` seed.
- **Tests:** one per rule at its boundary, levels 29/30/59/60, overrides, ruleset version change.
- **Commit:** `feat(risk): explainable rule-based risk scoring`

### B3 Order creation service
- **Scope:** `OrderCreationService.create(draft, ctx, tx?)` per spec §9 step 4 (customer upsert, snapshots incl. `shipping_quote`, reserve in variant order, COD payment, T1 history, attribution, `ip_hash`, risk holds, cart conversion for cart source, token hash, outbox events, duplicate guard).
- **Tests (e2e):** `Buy Now leaves the cart untouched`, `cart source converts cart`, `last unit race: one 201, one out_of_stock, reserved == 1`, `invalid destination rejected`, `connection/method not available rejected`, `snapshot survives rate and product changes`, `duplicate within 10 min returns first order`, `high risk → manual_review`.
- **Commit:** `feat(orders): central order creation service`

### B4 Checkout API
- **Scope:** `POST /checkout/quote`, `POST /checkout/orders` (Idempotency-Key, cart CSRF, honeypot, signed quote token with minimum delay, throttles), `IdempotencyService`.
- **Tests (e2e):** `replay identical`, `same key other body → 422`, `in flight → 409`, `price_changed → 409 with quote`, `honeypot → generic 400`, `throttle per phone`, `no CSRF → 403`, `signed-in sets customer_account_id`.
- **Commit:** `feat(checkout): quote and place-order endpoints`

### B5 Storefront checkout (web)
- **Scope:** `/[lang]/checkout` form (local wilaya/commune data, method, provider list when selection is on, stop desks), live quote, unavailable destination message; Buy Now on product page; route handler sets `nv_order_<n>` cookie and redirects; feature flag flipped.
- **Tests (Vitest):** `phone errors in 3 locales`, `commune resets on wilaya change`, `provider list only when enabled`, `price_changed flow`, `out_of_stock names the line`, `RTL`.
- **Commit:** `feat(web): checkout and Buy Now`

## Milestone C — After the order

### C1 Guest access and customer order detail
- **Scope:** `GET /order-access/:n` (`x-order-token`), `POST /order-access/:n/cancel`, `GET /customer/me/orders/:n`, `POST /customer/me/orders/:n/cancel`, `OrderPublicView` (no cost, risk, notes).
- **Tests:** `valid token`, `other order's token → 404`, `own orders only`, `cancel allowed only per T3/T6`, `no internal fields`.
- **Commit:** `feat(orders): guest access and customer order detail`

### C2 Customer tracking
- **Scope:** `POST /track` limited view incl. shipment timeline, carrier name, tracking number/link; `order_lookup_attempts` limits; audit lockouts.
- **Tests:** `limited view has no address line`, `identical responses for unknown order and wrong phone`, `6th failure 429`, `manual shipment shows carrier name and link`.
- **Commit:** `feat(orders): order tracking with brute-force protection`

### C3 Order and tracking pages (web)
- **Scope:** `/[lang]/orders/[n]`, `/[lang]/track-order`, `/[lang]/account/orders/[n]`; timelines in 3 locales.
- **Tests:** `no cookie asks for phone`, `cancel only when allowed`, `timeline labels per locale`.
- **Commit:** `feat(web): order page, tracking and account order detail`

### C4 Notifications behind provider interfaces
- **Scope:** migration `notifications_multichannel`; `NotificationService.emit`; `ChannelTransport` interface; email (existing), `SmsTransport`/`WhatsAppTransport` interfaces + `log` transports; channel resolution from `notifications` settings → `skipped_no_provider` when not configured; templates seed (events × ar/fr/en); SMS segment util; admin alerts.
- **Tests:** `sms/whatsapp skipped_no_provider when not configured`, `email still sent`, `locale fallback ar`, `dedup blocks second order.placed`, `resend allowed with new key`, `Arabic e-mail rtl`, `marketing needs opt-in`.
- **Commit:** `feat(notifications): multichannel notifications behind provider interfaces`

### C5 Call queue (staff confirmation)
- **Scope:** `GET /orders/confirmation-queue/next`, `POST /orders/:id/confirmation-queue/release`, `POST /orders/:id/calls` (outcome, duration, callback, changes, note → `verification_attempts`, transitions), max attempts and lock from settings; `POST /orders/:id/notes`.
- **Tests:** `two agents never get the same order`, `expired lock reclaimable`, `callbacks first`, `confirmed → T2 with method staff_call`, `reaching confirmation.maxCallAttempts (set to 2 in test) cancels as unreachable`, `notes and calls audited`.
- **Commit:** `feat(confirmation): staff call queue`

### C6 Phone verification
- **Scope:** migration `phone_verification`; `PhoneVerificationService` (start, resend, verify; HMAC codes; limits from settings); `POST /order-access/:n/phone-code`, `POST /order-access/:n/phone-code/verify`. Sends only through a configured channel; with none, mode stays `off` (A3 rule).
- **Tests:** `correct code sets phone_verified_at without confirming`, `lock after maxAttempts`, `expiry`, `resend limits`, `code stored only as HMAC`, `no provider → start refused, nothing sent`.
- **Commit:** `feat(confirmation): phone verification codes`

### C7 Auto-confirmation policy, expiry, confirmation settings UI
- **Scope:** `auto_confirmation.evaluate` handler (reads risk, verification, history; confirms only; reasons in metadata), expiry job (`confirmation.expiryHours`), web settings pages for confirmation, phone verification, auto-confirmation.
- **Tests:** `disabled by default`, `qualifying order auto-confirms when enabled`, `hold blocks auto-confirm`, `never cancels`, `expiry uses setting (set to 1h in test)`, `confirmed order older than expiry is never cancelled`, `order confirmed between query and transition is not cancelled (compare-and-set)`, `future callback not expired`.
- **Commit:** `feat(confirmation): auto-confirmation policy and expiry`

## Milestone D — Back office

### D1 Admin orders API
- **Scope:** `GET /orders` (filters/search/tabs), `GET /orders/:id` (timeline, risk reasons, shipments, default-weight flag, `allowedActions`), `POST /orders/:id/transitions`, `PATCH /orders/:id` (version check, re-reserve delta, reprice option, re-assess), `POST /orders/export` (audited).
- **Tests:** `filters combine`, `phone search any format`, `stale version → 409 no change`, `edit beyond stock → 409`, `edit refused with live shipment`, `transition without permission → 403`, `export audited`.
- **Commit:** `feat(orders): back-office orders API`

### D2 Admin orders list and detail (web)
- **Scope:** list with URL filters/tabs; detail with timeline, actions from `allowedActions`, edit, notes, shipment panel; navigation entry.
- **Tests:** `only allowedActions rendered`, `filters round-trip URL`, `stale_order prompt`.
- **Commit:** `feat(web): back-office orders`

### D3 Call queue (web)
- **Scope:** next order, call form, callback picker, notes, shortcuts.
- **Tests:** `callback requires time`, `next loads after submit`.
- **Commit:** `feat(web): confirmation call queue`

### D4 Risk administration
- **Scope:** rules, watchlist, overrides API + web (`customers.manage_risk`).
- **Tests:** `watchlist reason + expiry ≤180 d`, `lift needs reason`, `override affects next assessment`, `audited`.
- **Commit:** `feat(risk): rules, watchlist and overrides`

## Milestone E — Shipments

### E1 Shipment creation, retries, labels, cancellation
- **Scope:** `ShippingService.requestShipment` per spec §8.5 (pending row + outbox, success/failed/unknown handling, reconcile via `findShipmentByReference` when supported, attempt numbering), bulk request, `GET /shipments/:id/label` (when supported), `POST /shipments/:id/cancel`, `POST /shipments/:id/reconcile` (staff resolves unknown).
- **Tests (e2e, mocks):** `success → created + T5`, `validation error → creation_failed, order/reservations/stock unchanged`, `timeout → creation_unknown, no auto retry`, `mock with lookup resolves unknown without duplicate`, `retry after failure → attempt 2, never two live shipments`, `label unsupported → clear 409 unsupported`, `cancel unsupported → refused, order unchanged`, `cancel success releases stock`.
- **Commit:** `feat(shipping): shipment creation with safe retries`

### E2 Manual shipping
- **Scope:** `POST /orders/:id/shipments/manual` (carrier name, tracking, optional link template), `POST /shipments/:id/status` (manual events, normalized statuses only), drives T5/T8–T13.
- **Tests:** `manual shipment → ready_to_ship`, `manual handed_over commits stock once`, `invalid status sequence refused`, `audited`.
- **Commit:** `feat(shipping): manual shipments`

### E3 Tracking ingestion: webhooks and polling
- **Scope:** `POST /webhooks/shipping/:connectionId[/:token]`, raw body, `handleWebhook`, `webhook_events`, async processing, replay window; polling job (`next_poll_at`, documented limits); `ShipmentEventIngestor` → `shipment_events` → transitions.
- **Tests (mocks):** `valid HMAC processed`, `invalid stored not processed + alert`, `duplicate ignored`, `out-of-order delivered commits once`, `minimal mock polled, never webhooked`, `disconnected connection: webhook refused, history kept`.
- **Commit:** `feat(shipping): tracking via webhooks and polling`

## Milestone F — Returns and money

### F1 Returns with inspection and approval
- **Scope:** `POST /orders/:id/returns`, `POST /returns/:id/receive`, `/inspect` (per-line condition), `/approve` (`inventory.adjust`) → movements per spec §11; T14/T15; migration `returns_approval`; web screen.
- **Tests:** `no stock movement before approval`, `sellable → MAIN`, `damaged → DAMAGED`, `missing → no movement`, `partial return keeps delivered`, `invariants hold`.
- **Commit:** `feat(returns): inspection and approved restocking`

### F2 COD payout reconciliation
- **Scope:** CSV import (format from a sample you provide), matching by tracking number, variances, close → `settled` / `paid`; web screen.
- **Tests:** `matched settles`, `variance flagged`, `unknown unmatched`, `duplicate reference refused`.
- **Commit:** `feat(payments): COD payout reconciliation`

## Milestone G — Attribution and hardening

### G1 Ad attribution
- **Scope:** migration `attribution_extras`; `proxy.ts` capture (consent-aware), server sanitiser, `order_attributions`, `GET /reports/attribution`.
- **Tests:** `unknown keys dropped`, `values truncated`, `fbp/fbc/ttp only with ads consent`, `first touch kept`, `delivered counted once`.
- **Commit:** `feat(attribution): UTM and click-id attribution`

### G2 Hardening and docs
- **Scope:** Redis throttler storage, security review, `docs/architecture/ORDERS.md`, `SHIPPING.md` (how to add a provider), FRONTEND.md gaps, `.env.example` keys.
- **Tests:** full `pnpm turbo test test:e2e lint check-types build`.
- **Commit:** `docs(orders): orders and shipping architecture`

## Milestone P — Real providers (each gated)

Nothing in A–G waits for a carrier: every shipping task is tested with the
mock providers and the manual adapter.

### P0 Provider documentation review (one per provider or API family, no code)
**Blocked on:** official docs obtained (Yalidine: you sign in to its developer docs in the browser pane, or export them; others: from each company's merchant support).
- **Scope:** `docs/architecture/providers/<CODE>.md` from official docs only: family (own API, EcoTrack, Procolis…, confirming or correcting the spec §8.10 lead), mode, auth, hosts, rate limits, operations supported (→ capabilities), fields, location and rate endpoints (or official file format), status list → normalized mapping, webhooks and verification, cancel rules, labels, test mode. Undocumented items marked as such.
- **Acceptance:** you approve the capabilities and status mapping; catalogue status → `docs_reviewed`.
- **Commit:** `docs(providers): <provider> API review`

### P1 Provider adapter (one per provider or family)
**Blocked on:** its P0 approved **and** test credentials available.
- **Scope:** `shipping/providers/<family>/` implementing only documented operations; credential schema; registry entry; catalogue rows of that family → `adapter_available`; official file parser for S5 if the provider supplies one.
- **Tests:** contract suite on fixtures from documented examples; status mapping covers every documented status; live tests behind `<CODE>_LIVE_TEST=1` with test credentials.
- **Commit:** `feat(shipping): <provider> adapter`

**Queue** (runs as docs + test credentials arrive; spec §8.10):

| # | Provider / family | Gate today |
| --- | --- | --- |
| P-1 | Yalidine Express | docs behind sign-in; test credentials needed |
| P-2 | ZR Express (and Abex if the same Procolis API is confirmed) | official docs + credentials needed |
| P-3 | Maystro Delivery | official docs + credentials needed |
| P-4 | NOEST Express | official docs + credentials needed |
| P-5 | EcoTrack family (DHD, Conexlog, Rex Livraison, Speed Delivery, others on demand) | official EcoTrack docs + one carrier's credentials needed |
| P-6 | Guepex, Yalitec | first confirm whether they share Yalidine's platform |
| P-7 | EMS Champion Post | manual only unless EMS provides integration docs |
| P-8 | Remaining catalogue entries | manual until a lead is found |

Notification providers (SMS, WhatsApp) follow the same P0/P1 gate under `notifications/channels/<code>/`; none is selected, so none is scheduled.

---

## Final task breakdown

| # | Task | Depends on | Blocked externally? |
| --- | --- | --- | --- |
| A1 | Geography dataset (internal anchor) | — | official code list choice (spec §20.1) |
| A2 | SecretBox and credential storage | — | no |
| A3 | Settings service | — | no |
| A4 | Outbox worker | — | no |
| A5 | Order lifecycle schema, state machine, privacy | A3 | no |
| S1 | Provider registry, catalogue, adapter contract, mocks | A2, A4 | no |
| S2 | Shipping connections | S1, A3 | no |
| S3 | Location synchronisation and mapping | S2 (A1 for real data) | no (mocks) |
| S4 | Rates: manual and synchronised | S2 | no |
| S5 | Coverage and rate file import | S3, S4 | no |
| S6 | Delivery options and provider selection | S3, S4 | no |
| S7 | Settings → Shipping Providers (web) | S2–S5 | no |
| B1 | Pricing service | S6 | no |
| B2 | Risk engine | — | no |
| B3 | Order creation service | A5, B1, B2 | no |
| B4 | Checkout API | B3 | no |
| B5 | Storefront checkout (web) | B4 | no |
| C1 | Guest access, customer order detail | B3 | no |
| C2 | Customer tracking | C1, E2 | no |
| C3 | Order and tracking pages (web) | C1, C2 | no |
| C4 | Notifications behind provider interfaces (e-mail only sends) | A3, A4 | no |
| C5 | Staff call queue | A5 | no |
| C6 | Phone verification (stays off: no SMS provider) | C4 | no |
| C7 | Auto-confirmation (off by default), expiry, confirmation settings UI | C5 | no |
| D1 | Admin orders API | A5, B3 | no |
| D2 | Admin orders web | D1 | no |
| D3 | Call queue web | C5 | no |
| D4 | Risk administration | B2 | no |
| E1 | Shipment creation, safe retries, labels, cancellation | S2, A5 | no (mocks) |
| E2 | Manual shipping | S2, A5 | no |
| E3 | Tracking: webhooks and polling | E1 | no (mocks) |
| F1 | Returns with inspection and approval | A5 | no |
| F2 | COD payout reconciliation | E2 | payout CSV sample |
| G1 | Ad attribution | B4 | no |
| G2 | Hardening and docs | all | no |
| P-n | Provider docs review + adapter, per provider/family | S1–S6, E1, E3 | docs + test credentials |

**First usable release** (orders taken, confirmed by phone, shipped manually
with any catalogue carrier): A1–A5, S1–S7, B1–B5, C1, C2, C3, C4, C5, C7,
D1–D3, E2. Then E1, E3 (ready for the first real adapter), C6, D4, F1, F2,
G1, G2. P tasks whenever docs and credentials arrive.

Execution: one task at a time, in the order of the table (parallel only where
the dependencies allow). After each task: unit + e2e + lint + type checks,
failures or flaky tests reported with output, one commit. No destructive
migration, reset, merge or push without your explicit approval.

Task count: 36 (A 5, S 7, B 5, C 7, D 4, E 3, F 2, G 2), plus a P0/P1 pair per
provider or API family. Revision 2 had 34: file import (S5) and the web
settings split (S7) were added for provider-supplied vs manual data and the
catalogue.
