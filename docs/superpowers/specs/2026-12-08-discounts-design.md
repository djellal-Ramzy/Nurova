# Discounts and coupons (design)

Status: draft for approval (2026-12-08).

## 1. Intent

NUVORA sells cash on delivery in Algeria, mostly to people arriving from
social-media ads and influencer posts. The store has no way to offer a
discount today: pricing returns `discountTotal = 0` and keeps the seam for
this module (orders spec §2.7).

The owner asked for discounts and let us choose the scope. The scope below
serves what such a store does most: a code an influencer or an ad gives out
("AMINA10"), a store-wide promotion with no code ("−10% this weekend",
"free delivery from 8 000 DZD"), and knowing which code brought which sales.

The tables (`Discount`, `Coupon`, `CouponRedemption`, `OrderDiscount` and the
scope tables) and the `discounts.read` / `discounts.write` permissions
(held by `marketing_manager`) already exist. This module uses the part of
the schema listed in §2 and leaves the rest unused, unchanged.

## 2. Goals

1. **Discount kinds** (`valueType`): `percentage` (with an optional cap,
   `maxDiscountAmount`), `fixed_amount`, `free_shipping`.
2. **Two ways to apply** (`method`): `code` (one or more codes, typed by the
   customer) and `automatic` (no code).
3. **Conditions**: minimum subtotal (`minSubtotal`), first order only
   (`customerScope = first_order`), start and end dates, active switch.
4. **Limits**: total uses (`usageLimit`), uses per customer
   (`usageLimitPerCustomer`, a customer being a phone number), plus a
   per-code total limit (`Coupon.usageLimit`).
5. **Where a code came from**: a free label per code (`Coupon.source`, e.g.
   "influencer: Amina", "facebook ad november").
6. **Back office** (`/admin/discounts`): list with status, uses and the
   sales brought in; create, edit, stop; codes per discount.
7. **Storefront**: a code field on the checkout page; the discount shown in
   the checkout summary, the order confirmation, the customer's order page
   and tracking page; the best automatic discount applied with no action.
8. **Orders**: the discount recorded on the order (`OrderDiscount`), counted
   once per order, given back when the order is cancelled, kept correct when
   staff edit the order.
9. Every staff change audited.

## 3. Non-goals (later)

- `buy_x_get_y` (quantity tiers already cover "cheaper from 3").
- Discounts limited to products or collections (`appliesTo = products |
  collections`, `DiscountProduct`, `DiscountCollection`); collections have no
  back office yet. Product sales use `compareAtPrice`.
- Wilaya, payment-method and delivery-mode conditions.
- Batches of single-use codes, personal codes tied to a phone
  (`assignedPhoneE164`), abandoned-cart codes.
- Several discounts on one order (`combinable`).
- A code field on the cart page.
- A report page per code (the list shows uses and sales; a report comes with
  the marketing module).

## 4. Anti-goals

- A price the customer did not see: the order total must always equal the
  checkout summary the customer confirmed, or the order is refused with the
  existing "prices changed" answer (409) and re-quoted.
- A limit that can be beaten by two orders at once.
- Guessable codes or an endpoint that confirms which codes exist faster than
  a person types.
- A discount that silently survives an order edit that breaks its rules.

## 5. Approaches

1. **The code travels with each checkout request (chosen).** The checkout
   quote and the place-order request both carry an optional `couponCode`.
   `PricingService.quote` computes the discount; order creation re-prices
   with the same code (as it already re-prices everything) and records the
   use in its transaction. No new state; the existing "expected total"
   check protects the customer.
2. **The code is stored on the cart.** Survives a reload and shows on the
   cart page, but adds state, cart-merge rules on sign-in and a second place
   that prices. Not worth it for a one-page checkout.
3. **Staff apply discounts during the confirmation call.** Simple, but the
   advertised code would mean nothing to the customer before ordering, and it
   depends on staff remembering.

## 6. Rules

### 6.1 Which discount an order gets

One discount per order. Candidates:

- the typed code's discount, if the code is valid (§6.2);
- every automatic discount that is eligible.

The order gets the candidate worth the most to the customer (largest
amount); on a tie, the lower `priority` number, then the older discount. A
valid code that loses to an automatic discount is reported to the customer
("a better offer is already applied") rather than as an error.

### 6.2 Eligibility

A discount is eligible when all hold, at the moment of pricing:

- `isActive`, not deleted, `startsAt ≤ now < endsAt` (each optional);
- for a code: the code exists (case-insensitive, stored upper-case, spaces
  trimmed), is active, not expired, under its own `usageLimit`;
- `usageCount < usageLimit` (when set);
- subtotal ≥ `minSubtotal` (subtotal after quantity tiers, before discount
  and delivery);
- **phone-based rules**, checked only when the order is placed (§6.4):
  `first_order` means no earlier order from that phone that was not
  cancelled; `usageLimitPerCustomer` counts that phone's `applied`
  redemptions.

### 6.3 Amounts (DZD, two decimals, never negative)

- `percentage`: subtotal × value / 100, rounded to the nearest dinar
  (half up), capped by `maxDiscountAmount`, never above the subtotal.
- `fixed_amount`: min(value, subtotal).
- `free_shipping`: the delivery fee of the chosen option. The fee itself
  stays on the order as quoted; the discount line carries it
  (`target = shipping`). A delivery option that is already free gives 0, so
  this discount never wins over another one there.

`total = subtotal − discountTotal + shippingFee`, and the cash to collect
(`codAmount`) is that total, as today. Delivery-rate free-shipping
thresholds keep reading the subtotal **before** discount.

### 6.4 Checkout flow

- `POST /checkout/quote` gains optional `couponCode`. It does **not** take
  the phone: answering "first order only" or "already used" to any number
  would tell anyone whether that phone has ordered before (the repo hides
  this elsewhere: tracking answers the same for a wrong phone). Phone-based
  rules (`first_order`, `usageLimitPerCustomer`) are checked when the order
  is placed; a discount that carries one shows in the summary with the line
  "subject to conditions".
- The quote answer gains `discount: { label, amount, code, source:
  'code' | 'automatic' } | null` and `coupon: { code, status }` when a code
  was sent, `status` being `applied`, `better_offer_applied`, `unknown`,
  `expired`, `not_started`, `used_up`, `min_subtotal` (with the amount
  missing).
- `POST /checkout/orders` gains optional `couponCode`. Order creation
  re-prices with it and the phone; if the result differs from
  `expectedTotal`, the existing 409 is returned with the reason
  (`first_order_only`, `already_used`, or a §6.2 status) and the page
  re-quotes, showing why the discount changed. Placing an order is already
  limited per phone and needs a full order, so this is not a cheap lookup.
- `expectedTotal` becomes **required** whenever a code is sent or a
  discount applies, so a discount lost between quote and order always ends
  in the 409, never in an order at another price.
- Unknown codes are answered like any other status; quote requests already
  go through the rate limiter. A per-IP limit on quotes that carry an
  unknown code (10 per 10 minutes, then the code is ignored) stops guessing.

### 6.5 Recording a use

In the order-creation transaction:

- insert `OrderDiscount` (label snapshot in the order's locale, value type,
  amount, target, code) **and a snapshot of its rules**: `value`,
  `maxDiscountAmount`, `minSubtotal` (new nullable columns, §9), so later
  edits of the discount never touch old orders;
- insert `CouponRedemption` (`applied`) with the customer;
- increment `Discount.usageCount` and `Coupon.usageCount` with a
  conditional update (`WHERE usage_count < usage_limit`); if it affects no
  row the limit was reached by a concurrent order: the order is refused with
  the 409 "prices changed" answer and re-quoted (the customer sees the
  discount is gone). The per-phone limit relies on the order transaction's
  existing per-phone serialisation, or a row lock on the customer.

### 6.6 Cancellation and returns

- The `cancel` transition effect marks the order's redemptions `reversed`
  and decrements the counters, so the use is given back.
- Delivered, refused or returned orders keep their redemption (the code was
  used).

### 6.7 Staff order edits

The order keeps its `OrderDiscount` rows. When staff change items or
delivery, the same discount is recalculated from the rule snapshot on the
`OrderDiscount` row (§6.5), never from the live `Discount`, ignoring dates
and limits (the customer had the right at order time):

- percentage and fixed amounts are recomputed on the new subtotal;
- free shipping follows the new fee;
- if the subtotal falls below `minSubtotal`, the discount is removed, the
  edit preview says so, and the staff member confirms. Removal gives the use
  back exactly like a cancellation (§6.6: redemption `reversed`, counters
  decremented) and deletes the `OrderDiscount` row. A later edit that raises
  the subtotal again does not bring it back.

No new discount is added by an edit in this module.

## 7. Back office

Route `/admin/discounts` (live module, out of `PLANNED_ADMIN_MODULES`),
`discounts.read` to look, `discounts.write` to change.

- **List**: name, kind and value, method (code / automatic), status
  (active, scheduled, ended, stopped, used up), period, uses (`usageCount` /
  limit), sales brought in (sum of `total` of non-cancelled orders that used
  it), codes count. Filters: status, method. Search: name or code.
- **Create / edit** form: internal name; customer title AR (required), FR,
  EN… (`titleAr`, `titleFr`; EN falls back to FR, see §9); kind and value;
  cap for percentages; method; minimum subtotal; first order only; start,
  end; total limit; per-customer limit; priority.
- **Codes** (code discounts): add a code (typed, or generated: 8 characters
  from an unambiguous alphabet), its source label, its own limit and expiry;
  stop a code; per-code uses and sales.
- **Stop / delete**: stop = `isActive false`; delete = soft delete
  (`deletedAt`), allowed always; orders keep their snapshot.
- Editing the value of a discount already used is allowed; it affects new
  orders only.

## 8. API (staff)

- `GET /discounts` (list, filters, paging), `GET /discounts/:id`
- `POST /discounts`, `PATCH /discounts/:id`, `DELETE /discounts/:id`
- `POST /discounts/:id/codes`, `PATCH /discounts/:id/codes/:codeId`
- `GET /discounts/:id/orders` (orders that used it, paged)

Validation shared through `@nuvora/validation` (zod), contracts in
`@nuvora/contracts`. Codes: 3–32 characters, `A–Z 0–9 - _`, unique across
the store.

## 9. Constraints

- Money with `Prisma.Decimal`, two decimals, as in `pricing.ts`.
- Pricing stays the one place prices are computed (cart view shows no
  discount in this module; checkout and orders do).
- One migration: `discounts.title_en`; `order_discounts.value`,
  `max_discount_amount`, `min_subtotal` (all nullable).
- Locales: the schema has `titleAr` and `titleFr` only. An English title is
  added (`titleEn`, migration) so the three storefront languages are covered;
  English falls back to French, then Arabic.
- Conventions of the repo: no magic numbers, no loops/switch, explicit
  return types, one commit per task, tests with each task (unit for the rules,
  e2e for checkout, limits and cancellation).
- RTL-first admin and storefront, light and dark.

## 10. Left to the builder

- Exact component layout of the admin list and form (follow the existing
  admin screens: products, content).
- Where the code field sits on the checkout page (under the summary, folded
  behind "Have a code?").
- Paging sizes and the precise audit action names (`discount.created`, …).
