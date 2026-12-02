# Shipping (apps/api)

A provider-independent shipping layer: the store connects any carrier from
the catalogue, by API when NUVORA has an adapter for it, by hand otherwise.
Orders and Checkout never see a carrier; they talk to the services of the
`shipping` and `shipments` modules. Full design: spec §8
(`docs/superpowers/specs/2026-11-27-phase-4-orders-design.md`).

## Pieces

| Where | What |
| --- | --- |
| `shipping/catalogue.ts` | The known Algerian carriers: code, name, integration mode, API family, API host (only from reviewed docs), status `listed → docs_pending → docs_reviewed → adapter_available → retired`. Synced into `delivery_providers` at start-up. |
| `shipping/core/provider-adapter.ts` | The adapter contract: capabilities, `testConnection`, `getLocations`, `getRates`, `createShipment`, `findShipmentByReference`, `cancelShipment`, `trackShipment`, `getShippingLabel`, `handleWebhook`, `mapStatus`. |
| `shipping/core/base-provider-adapter.ts` | Every operation answers `unsupported` until an adapter overrides it. |
| `shipping/core/manual-provider-adapter.ts` | Manual connections (any carrier, no API). |
| `shipping/core/provider-registry.ts` | Picks the adapter of a connection: manual, or its provider's API family. The only place adapters are chosen. |
| `shipping/core/provider-http-client.ts` | The only HTTP client adapters use: HTTPS only, public hosts only (`host-guard.ts`, checked again at DNS time), timeouts, the provider's documented rate limit, redacted `integration_logs`. |
| `shipping/connections` | Connections (Admin → Settings → Shipping providers): credentials encrypted at rest (INTEGRATIONS.md), test, rotate, default, disconnect; webhook URL token. |
| `shipping/locations`, `rates`, `imports`, `options` | Provider locations mapped to the official wilayas / communes, rates (synchronised, manual or imported from a file), delivery options at checkout. |
| `shipments` | Shipments: creation with safe retries, labels, cancellation, manual shipments, carrier events, webhooks and polling. |

## Shipments

- **Creation** (`POST /orders/:id/shipments`, `shipping.manage`): a
  `pending_creation` row and a `shipment.create` outbox message in one
  transaction; the handler calls the carrier with the attempt's reference as
  idempotency key. Success → `created` and the order is ready to ship (T5).
  A refusal → `creation_failed` (order and stock untouched, staff alerted). A
  timeout → `creation_unknown`: **never retried automatically**; the carrier
  is asked by reference when it documents a lookup, otherwise staff
  reconcile (`POST /shipments/:id/reconcile`). The partial unique index
  forbids two live shipments for one order.
- **Manual** (`POST /orders/:id/shipments/manual`, `POST /shipments/:id/status`):
  a parcel given to any carrier outside an API; staff record its statuses,
  forward only.
- **Labels and cancellation** only when the carrier offers them (`409 unsupported` otherwise).

## Tracking: webhooks and polling

Every carrier event goes through `ShipmentEventIngestor`: oldest first, each
under the shipment's row lock. A forward move is applied (the order follows
through the state machine, stock committed once at handover); anything else
(late, repeated, backwards) is kept in `shipment_events` only. Events are
unique per shipment, status and time, so a webhook, a poll and a redelivery of
the same event change nothing twice. A raw status the adapter does not know is
kept raw and raises an admin alert; it never moves anything.

- **Webhooks**: `POST /api/webhooks/shipping/:connectionId` (public). The raw
  body is kept for signature checks. The adapter verifies the call as its
  provider documents; a provider without signatures gets a secret URL
  (`/:connectionId/:token`, only the token's SHA-256 stored, issued once by
  `POST /shipping/connections/:id/webhook-token`). Accepted calls are stored
  in `webhook_events` (dedup by the provider's event id) with a
  `shipping.webhook.process` outbox message, answered at once, applied
  later. Refused calls (bad signature or token, outside the replay window,
  unreadable) are stored as `ignored` (body capped at 16 KB), never processed,
  alert staff at most once an hour per connection, and are purged after 30
  days. A disabled or disconnected connection answers `410`.
- **Polling**: registered, not ended API shipments whose carrier documents
  tracking, at the carrier's documented interval (`next_poll_at`), claimed
  with `SKIP LOCKED` so several instances never ask about the same parcels.

## Adding a carrier

Nothing is coded from guesses: an endpoint, field, authentication method,
status or limit appears in an adapter only if the provider's official
documentation states it, and only after testing with real test credentials.

1. **P0 — documentation review (no code).** Collect the provider's official
   API documentation and test credentials. Write down: authentication,
   endpoints, request and response fields, error codes, status list, rate
   limits, webhook signature (or none), idempotency or lookup by reference,
   label format, cancellation window, COD limits, whether several providers
   share the same platform (one adapter can serve a whole API family).
   Set the provider's `catalogueStatus` to `docs_reviewed` and its
   `apiFamily` / `baseUrl` in `catalogue.ts`.
2. **P1 — adapter.** Create `shipping/providers/<family>/` with a class that
   extends `BaseProviderAdapter`:
   - `definition`: family, integration mode, credential fields (secret ones
     are encrypted and never shown again), adapter version, the docs URL and
     review date.
   - `getCapabilities()`: only what the docs state (operations, delivery
     modes, stop desks, rate source, idempotent creation / lookup,
     cancellation window, label formats, webhook signature and replay window,
     tracking interval, COD maximum, requests per minute).
   - Override only the operations the provider documents. Map its errors to
     `ProviderError` kinds (`validation`, `rejected`, `temporary`,
     `rate_limited`, `unknown_outcome`…): the shipment logic depends on them.
   - `mapStatus`: the provider's documented statuses to NUVORA's; anything
     else returns `null`.
   - Use only `ctx.http` for requests (never `fetch` directly) and
     `ctx.baseUrl` for the host.
3. **Register it** in the `ProviderRegistry` at start-up (the first real
   adapter adds that wiring: a provider of the shipping module that calls
   `registry.register(new YourAdapter())`).
4. **Contract tests**: add `describeProviderContract('<family>', …)` (see
   `test/shipping-providers.e2e-spec.ts`): every operation declared, the
   others answer `unsupported`, documented statuses mapped, unknown ones not.
   Add adapter unit tests against recorded responses from the provider's
   test environment (secrets removed).
5. Set `catalogueStatus` to `adapter_available`. Stores can now connect it
   by API from Admin → Settings → Shipping providers.

## Not built yet

- Real adapters: waiting for each provider's documentation and test credentials.
- COD payout reconciliation (task F2).
- A back-office screen for manual shipments and their statuses (the API exists).
