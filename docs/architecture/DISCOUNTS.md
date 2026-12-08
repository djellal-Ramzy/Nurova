# Discounts and campaigns (apps/api, apps/web)

Basket discounts (codes or automatic), and seasonal campaigns that lower
item prices. Design: `docs/superpowers/specs/2026-12-08-discounts-design.md`.
Permissions: `discounts.read` to look, `discounts.write` to change.

## Two kinds

| | Basket discount | Campaign |
| --- | --- | --- |
| `appliesTo` | `order` | `store`, `categories` (sub-categories included), `products` |
| Method | `code` or `automatic` | `automatic` only |
| Value | `percentage` (cap optional), `fixed_amount`, `free_shipping` | `percentage` (per-unit cap optional) or `fixed_amount`, per unit |
| Where it shows | from checkout on | cards, product page, cart, checkout, `/offers/<slug>` |
| On the order | `discountTotal`, one `OrderDiscount` (`target = order` or `shipping`) | lower `OrderItem.unitPrice`; one `OrderDiscount` per line (`target = line`), not in `discountTotal` |
| Limits | total, per code, per phone, first order, minimum subtotal | none (dates only) |

## Rules

- **One basket discount per order**: the candidate worth most to the
  customer; ties go to the lower `priority`, then the older discount. A
  valid code that loses reports `better_offer_applied`, not an error.
- **Amounts** (`discount-rules.ts`, DZD, `Prisma.Decimal`): percentages are
  rounded to the dinar half up, capped, never above the subtotal; free
  shipping is the quoted fee (0 on a free option, so it never wins there).
  Basket rules read the subtotal after tiers and campaigns.
- **Campaign price**: the lowest of the price before campaign (variant price
  or best tier) and each live campaign's price. Campaigns never stack with
  each other or with a tier. The struck price is the higher of the variant
  price and `compareAtPrice`.
- **Phone rules** (`first_order`, per-customer limit) are checked only when
  the order is placed, never in the quote, so a quote never tells whether a
  phone has ordered before. A discount carrying one shows "subject to
  conditions".
- **Codes**: 3–32 characters, `A–Z 0–9 - _`, unique, stored upper-case;
  generated codes are 8 characters from an unambiguous alphabet.
- **Guessing**: after 10 unknown codes in 10 minutes from one IP, every code
  from that IP is answered `unknown` (`coupon-guess-limiter.ts`, shared
  rate-limit store).

## Checkout and orders

- `POST /checkout/quote` and `POST /checkout/orders` take `couponCode`. The
  quote answers `discount` and `coupon: { code, status }`.
- `expectedTotal` is required whenever a code is sent or a discount applies;
  a discount lost between quote and order (limit reached, phone rule, ended)
  is the existing `409 price_changed` with a `reason`, and the page re-quotes
  and says why.
- Order creation inserts the `OrderDiscount` with a **rule snapshot**
  (`value`, `max_discount_amount`, `min_subtotal`), a `CouponRedemption`
  (`applied`), and increments the counters with a conditional update
  (`consumeUse`); losing that race is the 409 above.
- Cancellation gives the use back (`releaseUses`: redemptions `reversed`,
  counters decremented). Delivered, refused and returned orders keep it.
- Staff edits recompute from the snapshot (`recomputeDiscount`), never from
  the live discount; below `minSubtotal` the discount is removed after the
  staff member confirms, and the use is given back. Campaign lines keep
  their unit price unless repriced.

## Endpoints

Staff: `GET/POST /discounts`, `GET/PATCH/DELETE /discounts/:id` (delete is
soft), `POST /discounts/:id/codes`, `PATCH /discounts/:id/codes/:codeId`,
`GET /discounts/:id/orders`, `POST /discounts/media/signatures`,
`PUT/DELETE /discounts/:id/banner`.

Public: `GET /catalog/campaigns/:slug?locale=` (404 when unknown, not
started, ended or stopped); `GET /catalog/products` takes `campaign=<slug>`
and `onSale=true` (a live campaign, or `compareAtPrice` above the price).
Cards and the product page carry `sale` for the cheapest variant.

## Caching

Live campaigns are cached in the API for 30 s (`CAMPAIGN_CACHE_MS`), the
storefront catalogue for minutes. A campaign may appear or disappear on
listings that much late; cart and checkout always price live, and a gap is
the usual "prices changed" answer.

## Screens

- `/admin/discounts`: Discounts and Campaigns tabs (filters in the URL),
  a side sheet to create or edit, codes panel, orders that used a discount,
  campaign banner upload, category tree and product search pickers.
- Checkout: "Have a code?" folded under the summary; the order page lists
  named discount lines.
- Storefront: "−N%" badge and struck price on cards, sale price and
  countdown on the product page, "On sale" filter, `/offers/<slug>` (banner,
  title, countdown, the shop limited to the campaign; an ended offer is a
  404 page pointing to the shop).

## Tests

Unit: `discount-rules.spec.ts`, `discount-schemas.spec.ts`. End to end:
`discounts-admin`, `pricing`, `checkout-discounts`, `discount-usage`,
`catalog-public`. Web: `features/discounts/discounts.test.ts`,
`features/checkout`, `features/shop/shop.test.ts`.
