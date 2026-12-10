# Orders (apps/api)

How an order is taken, confirmed, shipped, returned and reported. The full
design (every rule and its reason) is in
`docs/superpowers/specs/2026-11-27-phase-4-orders-design.md`; this page is the
map of the code. Shipping providers have their own page: SHIPPING.md.

## Rules that hold everywhere

- **One writer per fact.** Only `OrderCreationService` creates orders; only
  `OrderTransitionService` writes `orders.status`; only `InventoryService`
  touches stock; only `ShippingService`-side code (the `shipments` and
  `shipping` modules) talks to carrier adapters.
- **No outbound HTTP inside a database transaction.** Side effects (carrier
  calls, notifications, phone codes, webhook processing) go through the
  transactional outbox (`modules/outbox`): the message is written in the same
  transaction as the change, a worker runs it afterwards, at least once.
  Handlers are idempotent.
- **No configurable value in code.** Store-level values (expiry, call
  attempts, phone verification, parcel weight, privacy retention, SMS /
  WhatsApp switches) live in `SettingsService` (Admin → Settings), each with
  a default, bounds and an audit entry.
- **Money** is `Decimal(12,2)` DZD in the database and decimal strings in
  contracts; never a float.
- **Statuses** are `text` columns with a CHECK and a TypeScript union.
- **Audited**: every staff action writes `audit_logs` (append-only).

## Modules

| Module | Responsibility |
| --- | --- |
| `checkout` | Public quote and place-order endpoints: quote tokens (anti-bot minimum delay), `Idempotency-Key`, phone ceiling, honeypot, attribution sanitising. |
| `orders` | `OrderCreationService`, `OrderTransitionService` + state machine, guest access tokens, tracking (`POST /track`), back-office list / detail / edit / export. |
| `pricing` | Server-side prices, tiers, weight (default parcel weight flagged), delivery fee from local rates. |
| `risk` | Rule engine (weights editable), watchlist, trusted / blocked overrides; holds risky orders for staff review, never rejects. |
| `confirmation` | Staff call queue (locks, attempts, callbacks), phone verification codes, auto-confirmation policy (off by default), expiry of unconfirmed orders. |
| `notifications` | Templates per locale and channel, `notification.send` outbox handler; e-mail sends, SMS / WhatsApp stay `skipped_no_provider` until a provider is connected and enabled. Admin alerts (`admin_notifications`). |
| `shipments` | Shipment creation with safe retries, labels, cancellation, manual shipments, carrier events, webhooks and polling (see SHIPPING.md). |
| `returns` | Returns: receive → inspect → approve; stock moves only at approval. |
| `attribution` | UTM / click-id attribution stored with the order, consent-aware; `GET /reports/attribution`. |
| `inventory` | Stock per location (`MAIN`, `DAMAGED`), reservations, movements. |

## Order lifecycle

`awaiting_confirmation → confirmed → preparing → ready_to_ship → shipped →
out_for_delivery ⇄ failed_delivery → delivered`, with `cancelled`,
`returning` and `returned`. Transitions are a table
(`orders/state-machine/transitions.ts`): each names its actors, permission,
guards and effects. History is append-only (`order_status_history`).

| | Action | From → to | Main effect |
| --- | --- | --- | --- |
| T1 | (creation) | → awaiting_confirmation | reserve stock |
| T2 | confirm | awaiting_confirmation → confirmed | keep reservation |
| T3 / T6 / T7 | cancel | before handover → cancelled | release stock; T7 only once the carrier cancelled the shipment |
| T4 | start_preparing | confirmed → preparing | — |
| T5 | mark_ready_to_ship | confirmed / preparing → ready_to_ship | a shipment exists at the carrier (or recorded by hand) |
| T8 | mark_shipped | ready_to_ship → shipped | **commit stock** (`sale` movement) |
| T9 / T12 | mark_out_for_delivery | shipped / failed_delivery → out_for_delivery | — |
| T10 | mark_delivered | shipped / out_for_delivery / failed_delivery → delivered | COD collected by the carrier |
| T11 | mark_delivery_failed | out_for_delivery → failed_delivery | — |
| T13 | start_return | shipped / out_for_delivery / failed_delivery → returning | payment failed; refusal counted in the customer's risk profile |
| T14 / T15 | mark_returned | returning / delivered → returned | only through a return's reception (see Returns) |

Carrier events may skip states or arrive late: the state machine replays the
missing forward steps in order inside one transaction (so T8's stock commit
happens exactly once) and ignores backwards ones. Staff transitions carry
`expectedVersion` (`409 stale_order` when someone else changed the order).

## Taking an order

`POST /api/checkout/orders` → `CheckoutService.place` → `OrderCreationService.create`:

1. Resolve the lines (cart or Buy Now), price them on the server
   (`409 price_changed` when the total the customer saw differs).
2. Validate destination, delivery mode, phone and name; assess risk.
3. One transaction: customer upsert by phone, order number, order and item
   snapshots, stock reservation per line in variant-id order
   (`409 out_of_stock`), COD payment, history, risk assessment, attribution and
   consent, cart converted, access-token hash, outbox follow-ups
   (`notification.send`, `phone_verification.start` when required,
   `auto_confirmation.evaluate` when enabled).
4. The access token is returned once; the web keeps it in an httpOnly cookie.

Same phone and same items within 10 minutes return the first order.
`Idempotency-Key` replays an identical response; a different body is `422`.

## Discounts on an order

Pricing gives the lines their campaign price (`OrderItem.unitPrice`, with
`listPrice` and the saving in `discountAmount`) and at most one basket
discount (`discountTotal`). Each is recorded as an `OrderDiscount` row
with a label in the order's locale and a snapshot of its rules: line rows
(`target = line`) for campaigns, outside `discountTotal`; one `order` or
`shipping` row for the basket discount, with its `CouponRedemption`.
`codAmount = subtotal − discountTotal + shippingFee`. Cancelling gives a
code's use back; staff edits recompute from the snapshot. Details:
DISCOUNTS.md.

## Confirmation

- **Call queue** (`orders.confirm`): one agent holds an order for a few
  minutes; outcomes are confirmed, unreachable (attempts counted, the last
  one cancels), callback at a time, cancelled with a reason.
- **Phone verification**: one-time code by SMS / WhatsApp, rate-limited and
  hashed; off until a provider is connected.
- **Auto-confirmation**: off by default; only low-risk orders, never held ones.
- **Expiry**: orders left unconfirmed past `confirmation.expiryHours` are
  cancelled as unreachable (never confirmed or shipped ones).

## Stock

| Moment | Effect |
| --- | --- |
| Order created | reserve |
| Cancelled before handover | release |
| Handover to the carrier (T8) | commit: on-hand and reserved drop, `sale` movement |
| Return approved | per line: sellable → `return_restock` at `MAIN`; damaged → `return_restock` at `DAMAGED`; missing → no movement |

Invariant checked by the tests: for every variant, `reserved` equals the sum
of its active reservations.

## Returns

`POST /orders/:id/returns` (orders.write): a parcel coming back (order
`returning`) brings every shipped line, once per parcel; a delivered order's
customer return takes chosen lines (never more than delivered and not yet
claimed) and a reason. Then `receive` (T14, or T15 once every delivered unit
is back), `inspect` (a condition per line, correctable), `approve`
(`inventory.adjust`: the only step that moves stock, exactly once). The direct
`mark_returned` transition is refused (`409 use_returns`).

## Customers and privacy

- Guests read their order with the access token (`GET /order-access/:number`);
  signed-in owners without it. `POST /track` (order number + phone) answers
  the same for an unknown order and a wrong phone, and locks after 5
  failures per order number per hour (20 per IP hash).
- The customer IP is never stored, only a keyed hash (`PRIVACY_HASH_KEY`),
  and only while `privacy.storeIpHash` is on; hashes and user agents are
  cleared after their retention by the maintenance job.

## Attribution

The storefront proxy notes campaign parameters (first touch once, last touch
each time); checkout sends them. The API keeps known keys only, capped, the
landing path without its query and the referrer's host, and ad-pixel browser
ids (`fbp`, `fbc`, `ttp`) only with ads consent. The storefront has no consent
banner yet, so in practice no ad-pixel id is stored. `GET /reports/attribution`
(reports.read) counts orders, confirmed, delivered (once per order), returned
and cancelled per last-touch source / medium / campaign.

## Background work

| What | Where | Schedule |
| --- | --- | --- |
| Outbox worker | `outbox/outbox-worker.service.ts` | `OUTBOX_INTERVAL_SECONDS` |
| Tracking polls | `shipments/shipment-tracking-poller.service.ts` | `SHIPMENT_TRACKING_INTERVAL_SECONDS` |
| Carrier location / rate sync | `shipping/locations`, `shipping/rates` | `SHIPPING_SYNC_INTERVAL_MINUTES` |
| Confirmation expiry, purges | `confirmation-expiry.service.ts`, `maintenance` | `MAINTENANCE_INTERVAL_MINUTES` |

Outbox topics: `notification.send`, `phone_verification.start`,
`auto_confirmation.evaluate`, `shipment.create`, `shipping.webhook.process`,
`shipping.sync_locations`, `shipping.sync_rates`. Dead messages raise an admin
alert. Every schedule is `0` in tests (they run the work directly) and safe
with several instances (row locks, `SKIP LOCKED`, advisory locks).

## Rate limiting

One budget per client IP for the whole API (`API_RATE_LIMIT_PER_MINUTE`) and a
stricter one on sign-in routes. Counters are per instance unless
`RATE_LIMIT_STORE=redis` (shared through `REDIS_URL`; fails open with a logged
error if Redis is down). Checkout, phone codes and tracking have their own
database-backed limits on top.

## Not built yet

- COD payout reconciliation (task F2): waits for a carrier's payout statement sample.
- Real carrier adapters (P tasks): wait for each provider's documentation and test credentials.
- A storefront consent banner (ads consent), and a back-office screen for the attribution report.
- A back-office screen to record manual shipments and their statuses (the API exists).

## Tests

`pnpm --filter @nuvora/api test:e2e` runs every flow against a real
PostgreSQL test database with test carriers (`test/support/mock-providers.ts`):
the last-unit race, double submit, unknown carrier outcome, out-of-order
delivery, tracking enumeration and lockout, returns restocking only at
approval.
