# ZR Express — API review (P0)

Catalogue code `zr_express`. Reviewed 2026-12-01 from the **official** documentation
only: <https://docs.zrexpress.app> (guides and API reference, index at
<https://docs.zrexpress.app/llms.txt>). The open-source `dz-delivery` SDK was used
as a pointer to these pages, never as a source of truth.

Status: **review written, mapping awaiting approval**. The catalogue stays
`docs_pending` until the owner approves the capabilities and status mapping
below and the open questions are answered with a real account.

## Platform

- Own API ("ZREXPRESS Suppliers Services API", also branded ProDelivery in
  the webhook pages). Not EcoTrack, not Procolis: the catalogue lead about a
  legacy Procolis API concerns an older generation; this review covers the
  current platform only. Abex is **not** shown to share it.
- Host `https://api.zrexpress.app`, versioned paths `/api/v{version}/…`
  (`1` by default). JSON over HTTPS.
- **No sandbox is documented.** Tests run on the merchant's real account
  (see "Testing" below).

## Authentication

Every call sends two headers (reference pages of each endpoint):

| Header | Value | Credential field |
| --- | --- | --- |
| `X-Api-Key` | secret token generated in the ZR portal (API Rest → Token API) | `apiKey` (secret, write-only) |
| `X-Tenant` | the merchant's tenant id | `tenantId` (required, not secret) |

- A token is shown **once** and is valid for **7, 30, 90, 180 or 365 days**
  (chosen at creation). The connection must therefore expect `auth_failed`
  when it expires; staff rotate it from the connection screen.
- Doc conflict: the label and webhook-endpoint pages show
  `Authorization: Bearer …` instead of `X-Api-Key`; the OpenAPI security
  section lists both schemes. Assumption to verify with the account: the
  API key works everywhere.

## Operations

| NUVORA operation | ZR endpoint | Notes |
| --- | --- | --- |
| `testConnection` | `POST /territories/search` (page of 1) | Any authenticated read; the guide's own example is `GET /users/profile`. |
| `getLocations` | `POST /territories/search` (`level` wilaya / commune, `parentId`) + `POST /hubs/search` | Territories carry `id` (UUID), `code` (int), `name`, `postalCode`, `level`, `parentId`, `delivery.hasHomeDelivery`, `delivery.hasPickupPoint`. Hubs give the stop desks (pickup points). Paginated. |
| `getRates` | `GET /delivery-pricing/rates` (all) or `/rates/{toTerritoryId}` | Per destination territory: `deliveryPrices[]` = `{ deliveryType, price }`. Supplier-specific prices win over the price list. **No weight bands, no origin parameter, no return price** in this response. |
| `createShipment` | `POST /parcels` | See below. Response `201 { id }` only. |
| `trackShipment` | `GET /parcels/{trackingNumber}` and `GET /parcels/{parcelId}/state-history` | State history is **rate limited** and officially "not recommended" for real-time tracking (no figure given). |
| `handleWebhook` | Svix-signed POST to our endpoint | Recommended path. See "Webhooks". |
| `cancelShipment` | `DELETE /parcels/{id}` | Needs the parcel UUID. Window not documented (see questions). |
| `getShippingLabel` | `POST /parcels/labels/individual` | Returns **HTML** files on expiring Azure SAS URLs, not PDF. |

### Creating a parcel

Body (`CreateParcelRequest`), mapped from our `CreateShipmentRequest`:

| ZR field | Required | From NUVORA |
| --- | --- | --- |
| `customer.customerId` | yes (UUID) | a new random UUID per parcel (the docs allow any GUID when no ZR customer is linked) |
| `customer.name` | yes, 2–100 chars | `recipient.fullName` |
| `customer.phone.number1` / `number2` | yes / no, international format | `recipient.phoneE164` / `phoneAltE164` |
| `deliveryAddress.cityTerritoryId` / `districtTerritoryId` | yes (UUIDs) | the ZR territory ids stored by our location mapping |
| `deliveryAddress.street` | no | `destination.addressLine` |
| `deliveryType` | yes: `home`, `pickup-point` (`return` also listed) | `home` / `stop_desk` |
| `hubId` | when `pickup-point` | `destination.externalStopDeskId` |
| `orderedProducts[]` | yes, ≥ 1: `productName`, `unitPrice`, `quantity`, `stockType` | one line per order item, `stockType: "none"` (we do not use ZR's catalogue or warehouse) |
| `description` | yes, 2–250 chars | `parcel.description` (truncated) |
| `amount` | yes, **≤ 150 000 DZD including the delivery fee** | `codAmount` |
| `weight.weight` | no | `parcel.weightGrams` — **unit not stated** in the docs |
| `externalId` | no, ≤ 100 chars, **unique across all parcels** | our attempt reference (`shipments.idempotency_key`) |
| `stateId` | no | the account's `ReadyToDispatch` state id (see below) |

- Without `stateId` the parcel is created as **`OrderReceived`** and must be
  moved to **`ReadyToDispatch`** before the hub accepts it. Passing the
  `ReadyToDispatch` id at creation makes it one step. State ids are **per
  account**: they come from `POST /workflows/search` (cached; the docs set a
  3-day cache on that call).
- The answer is only `{ id }`: the adapter then reads the parcel
  (`GET /parcels/{id}`) for its `trackingNumber`.
- Error bodies are RFC 7807 `ProblemDetails` (`type`, `title`, `status`,
  `detail`, `instance`). **No error codes or duplicate-`externalId` answer
  are documented.**

### Webhooks

- Registered through the API: `POST /webhooks/endpoints` with our URL and
  `eventTypes`; the signing secret (`whsec_…`) comes from
  `GET /webhooks/endpoints/{endpointId}/secret`.
- Events: `parcel.state.updated`, `parcel.state.situation.created`,
  `parcel.isReturn.updated`. Envelope `{ eventType, occurredAt, data }`,
  `data` = the full parcel (`state`, `situation`, `isReturn`,
  `trackingNumber`, `externalId`, `deliveryPrice`, `returnPrice`, …).
- Signed with **Svix** (`svix-id`, `svix-timestamp`, `svix-signature`,
  HMAC-SHA256). Retried automatically on 5xx; 4xx is not retried. Events can
  arrive **out of order**: `occurredAt` gives the real time; the docs mention
  an idempotency key per event (Svix's `svix-id`).
- Replay window: not stated by ZR; Svix's own verification uses 5 minutes.

## Status mapping (proposal — needs your approval)

ZR has **states** (from the account's workflow) and **situations** (sub-states
inside a state). The docs never publish the full list; the names below are
the ones shown in their examples. The adapter will read the account's
workflow and keep any unlisted state **raw** (staff alerted, nothing moves),
as every NUVORA adapter does.

| ZR state (example names) | NUVORA status |
| --- | --- |
| `OrderReceived` / `commande_recue`, `commande_confirmee`, `en_traitement`, `appel_confirmation` | none (before dispatch; kept raw) |
| `ReadyToDispatch` / `pret_a_expedier` | `created` |
| `confirme_au_bureau`, `colis_recuperer` | `handed_over` |
| `vers_wilaya`, hub / transfer states | `in_transit` |
| `OnDelivery` / `en_livraison`, `OutForDelivery` / `sortie_en_livraison` | `out_for_delivery` |
| `livre`, `encaisse` | `delivered` |
| `isReturn` becomes true, `attente_recuperation_fournisseur` | `returning` |
| `recupere_par_fournisseur`, `reinjecte_dans_stock` | `returned_to_sender` |
| parcel deleted by us | `cancelled` |

| ZR situation (examples) | NUVORA |
| --- | --- |
| `Ne répond pas 1/2/3`, `Injoignable`, `Commune erronée`, `Reporté à une date ultérieure` | `delivery_failed` event (attempt failed; the parcel stays out for delivery until ZR moves it) |
| `Appel téléphonique`, `SMS envoyé` | kept as history only |
| `Commande annulée` | kept raw until confirmed (customer refusal → ZR should then mark the return) |

## Capabilities (proposal)

| Capability | Value |
| --- | --- |
| Operations | all eight: test, locations, rates, create, cancel, track, label, webhook |
| Delivery modes | `home`, `stop_desk` (pickup point = hub) |
| Locations | stop desks yes; wilaya `code` matches the official number (example: 25 Constantine); commune codes **not stated** — mapped by name / postal code, confirmed by staff |
| Rates | source `api`, `byWeight: false` |
| Create | `twoPhase: false` (created directly as `ReadyToDispatch`), `idempotentByReference: true` (unique `externalId`, behaviour on duplicates to confirm), `lookupByReference`: search with an `externalId` filter, **to confirm** |
| Cancel | allowed until `created` (window not documented; we only delete before hand-over) |
| Labels | HTML on an expiring URL — **needs a new `html_url` label kind** in our contract (only PDF kinds exist today) |
| Webhooks | `hmac` (Svix), replay window 300 s |
| Tracking | polling only as a safety net (rate limited, interval not documented): proposal every 6 hours for shipments with no webhook event for a day |
| COD maximum | 150 000 DZD (including delivery) |
| Requests per minute | not documented |

## Payouts (task F2)

ZR exposes the money it pays the merchant through the API, so F2 for ZR does
**not** need a CSV file:

- `POST /supplier-payment/search`: payments (`amount`, `status`,
  `referenceId`, `createdAt`, `costService.storage/labelling`).
- `POST /treasury-transactions/search/supplier-payment/by-supplier-payment/{id}`:
  the transactions of one payment, each with the parcel's `trackingNumber`,
  `deliveryPrice`, `isFree`, `isExchange` and the amount.
- `POST /supplier-payment/{id}/details`, `POST /supplier-payment/export`,
  balance and transaction stats.

## Documentation conflicts and gaps

1. Auth header: `X-Api-Key` everywhere except the label and webhook pages
   (`Authorization: Bearer`).
2. Parcel deletion: text says `204 No Content`, the OpenAPI says `200`.
3. State update: OpenAPI `PATCH /parcels/{id}/state`, example uses `POST`.
4. Individual labels: "max 100" in the summary, "up to 50" in the details.
5. Weight unit of `weight.weight` not stated.
6. No error codes, no rate-limit figures, no sandbox.

## Open questions (answered with your account before P1)

1. The full workflow of your account: every state and situation name, to
   finish the mapping above.
2. What creating a second parcel with the same `externalId` returns.
3. Whether `POST /parcels/search` accepts a filter on `externalId`.
4. Until which state deletion is accepted.
5. Whether the API key alone works on the label and webhook endpoints.
6. The weight unit.

## Testing

No sandbox: P1 tests run on your real ZR account. Safe path: create a parcel
**without** `stateId` (it stays `OrderReceived`, the hub never picks it up),
read it, track it, then delete it. Webhooks are tested with a public URL to
the API (a tunnel in development).

## What we need from you

- A ZR Express merchant account with API access.
- In the ZR portal: API Rest → Token API → create a token (365 days), and
  your tenant id.
- For the P1 live tests: put both **yourself** in the local `.env`
  (`ZR_EXPRESS_API_KEY`, `ZR_EXPRESS_TENANT`, read only when
  `ZR_EXPRESS_LIVE_TEST=1`). Never in a chat, an e-mail or a commit.
- Once the adapter ships, stores connect ZR from Settings → Shipping
  providers → ZR Express → Connect (API mode), where the key is stored
  encrypted.
