# Discounts, Coupons and Seasonal Campaigns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Basket discounts (codes and automatic) and seasonal campaigns (dated per-item price cuts) priced in the one pricing path, recorded on orders, managed in `/admin/discounts` and shown in the storefront.

**Architecture:** A pure rules file (`discount-rules.ts`) decides eligibility and amounts; a lookup service loads live rules; `priceItems` applies campaigns per line (cart, checkout, orders agree) and `PricingService.quote` adds the one basket discount. Order creation records uses atomically; cancellation and staff edits give them back or recompute from a snapshot. A NestJS `discounts` module serves the admin; the public catalogue gains campaign pages, an `onSale` filter and a `sale` block on cards.

**Tech Stack:** NestJS + Prisma (Decimal) + class-validator, zod 4 in `@nuvora/validation`, Next.js 16 `'use cache'`, TanStack Query, shadcn/ui on Base UI, vitest + supertest.

**Spec:** `docs/superpowers/specs/2026-12-08-discounts-design.md`

## Global Constraints

- One migration `0030_discounts` (spec §9): `discounts.title_en`, `slug` (unique, nullable), `banner_public_id`, `banner_url`, `show_countdown` (default false); table `discount_categories (discount_id, category_id)` PK both, cascade; `order_discounts.value`, `max_discount_amount`, `min_subtotal` (nullable Decimal(12,2)).
- `method`: `code | automatic`. `appliesTo`: `order` (basket) | `store | categories | products` (campaign). Basket `valueType`: `percentage | fixed_amount | free_shipping`; campaign: `percentage | fixed_amount`.
- Money: `Prisma.Decimal`, 2 decimals; computed discounts rounded to the dinar **half up** (`toDecimalPlaces(0, ROUND_HALF_UP)`), never negative, never above what they reduce.
- One basket discount per order: largest amount; tie → lower `priority`, then older `createdAt`.
- Codes: 3–32 chars `[A-Z0-9_-]`, stored upper-case trimmed, unique store-wide; generated codes 8 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`.
- Coupon statuses: `applied`, `better_offer_applied`, `unknown`, `expired`, `not_started`, `used_up`, `min_subtotal`; place-order extra reasons `first_order_only`, `already_used`.
- Quote never takes the phone; phone rules only at place-order.
- `expectedTotal` required on place-order when `couponCode` is sent or any discount applies; mismatch → existing 409 `prices_changed` with `reason`.
- Unknown-code guessing: 10 quotes with an unknown code per IP per 10 minutes, then codes are ignored (status `unknown`).
- Campaign lines: `subtotal` is after campaigns; `discountTotal` = basket discount only; line `OrderDiscount` rows (`target = 'line'`) are never summed into it.
- Locales `ar` required, `fr`, `en` optional; title fallback EN → FR → AR.
- Permissions: `discounts.read` / `discounts.write`; public endpoints unauthenticated; every staff write audited (`discount.created|updated|deleted|code_added|code_updated|banner_set|banner_cleared`).
- Repo rules: no magic numbers, no loops/switch/nested ternaries, explicit return types, regexes with an example comment; CRLF-safe edits.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. One commit per task. No push. Never stage `.agents/`, `.claude/`, `.mcp.json`, `skills-lock.json`.

## Review Focus

1. **Two orders race for the last use of a limited code** → exactly one gets it; the other gets 409 `prices_changed` (Task 4 e2e `last use goes to one order`).
2. **Code typed in lower case with spaces** (`" amina10 "`) → applied as `AMINA10` (Task 2 test `normalizes codes`).
3. **Percentage campaign on a 999 DZD item** → 799 at −20% (799.2 → 799), never 799.20, and a fixed campaign larger than the price → 0, not negative (Task 2 test `campaign price rounding`).
4. **Discount edited after an order used it** → the order's edit recompute uses the snapshot, not the new value (Task 5 e2e `edit uses snapshot`).
5. **Campaign that ended between card render and checkout** → checkout prices without it and the order is not placed at the stale price (Task 4 e2e `ended campaign re-quotes`).

---

### Task 1: Migration and shared schemas

**Files:**
- Create: `packages/database/prisma/migrations/0030_discounts/migration.sql`; modify `packages/database/prisma/schema.prisma` (`Discount` new fields + `categories DiscountCategory[]`, model `DiscountCategory`, `Category.discounts`, `OrderDiscount` snapshot fields, comments for new `appliesTo` values)
- Create: `packages/validation/src/discounts.ts`, export from `index.ts`
- Create: `packages/contracts/src/discounts.ts`, export from `index.ts`; modify `packages/contracts/src/checkout.ts`, `catalog-public.ts`, `order-public.ts`
- Test: `apps/api/src/modules/discounts/discount-schemas.spec.ts`

**Interfaces — Produces:**
- validation: `COUPON_CODE_PATTERN` (`/^[A-Z0-9_-]{3,32}$/`), `normalizeCouponCode(raw: string): string` (trim + upper-case), `DISCOUNT_VALUE_TYPES`, `CAMPAIGN_TARGETS = ['store','categories','products']`, `discountInputSchema` (basket) and `campaignInputSchema` (zod; campaign requires `startsAt < endsAt`, `slug` `/^[a-z0-9-]{2,60}$/`, percentage value 1..90, fixed value > 0, `categoryIds` non-empty when target `categories`, `productIds` non-empty when `products`), `couponInputSchema` (`code?`, `source?` ≤ 80, `usageLimit?` ≥ 1, `expiresAt?`).
- contracts: `COUPON_STATUSES`, `type CouponStatus`, `type CheckoutDiscount = { label: string; amount: string; code: string | null; source: 'code' | 'automatic'; conditional: boolean }`, `type CheckoutCoupon = { code: string; status: CouponStatus; missingAmount: string | null }`, `type LineCampaign = { label: string; endsAt: string; showCountdown: boolean; slug: string | null }`, `type PublicSale = { price: string; listPrice: string; percent: number; endsAt: string | null; showCountdown: boolean; campaignSlug: string | null }`, admin views `DiscountListItem`, `DiscountDetail`, `CouponView`, `CampaignListItem`, `CampaignDetail`, `PublicCampaign`.
- `CheckoutQuote` gains `discount: CheckoutDiscount | null`, `coupon: CheckoutCoupon | null`; `CheckoutQuoteLine` gains `campaign: LineCampaign | null`; `PublicProductCard` and product detail gain `sale: PublicSale | null`; public order view gains `discounts: { label: string; amount: string }[]`.

- [ ] **Step 1:** Write `discount-schemas.spec.ts`: `normalizes codes` (`' amina10 '` → `'AMINA10'`), rejects `'A B'`, `'AB'`, 33 chars; campaign rejects `endsAt ≤ startsAt`, target `categories` with `[]`, percentage 0 and 95; basket accepts `free_shipping` without `value`.
- [ ] **Step 2:** Run `pnpm --filter @nuvora/api exec vitest run src/modules/discounts/discount-schemas.spec.ts` → FAIL (module missing).
- [ ] **Step 3:** Write the migration and schema changes; run `pnpm --filter @nuvora/database exec prisma migrate dev --name discounts --create-only` only if the SQL must be generated, then hand-check it matches the constraints; `prisma generate`.
- [ ] **Step 4:** Implement the validation and contracts files; build both packages (`pnpm --filter @nuvora/contracts build`, `pnpm --filter @nuvora/validation build`).
- [ ] **Step 5:** Run the spec → PASS; `pnpm -r exec tsc --noEmit` clean.
- [ ] **Step 6:** Commit `feat(discounts): schema and shared contracts`.

### Task 2: Discount rules (pure)

**Files:**
- Create: `apps/api/src/modules/discounts/discount-rules.ts`
- Test: `apps/api/src/modules/discounts/discount-rules.spec.ts`

**Interfaces — Produces:**
- `type BasketRule = { id: string; label: Localized; valueType: 'percentage' | 'fixed_amount' | 'free_shipping'; value: Decimal | null; maxDiscountAmount: Decimal | null; minSubtotal: Decimal | null; firstOrderOnly: boolean; usageLimitPerCustomer: number | null; priority: number; createdAt: Date }` (`Localized = { ar: string; fr: string | null; en: string | null }`)
- `type CampaignRule = { id: string; slug: string | null; label: Localized; valueType: 'percentage' | 'fixed_amount'; value: Decimal; target: 'store' | 'categories' | 'products'; categoryIds: ReadonlySet<string>; productIds: ReadonlySet<string>; endsAt: Date; showCountdown: boolean }`
- `basketAmount(rule: BasketRule, subtotal: Decimal, shippingFee: Decimal): Decimal`
- `pickBasketDiscount<T extends { rule: BasketRule }>(candidates: readonly T[], subtotal: Decimal, shippingFee: Decimal): (T & { amount: Decimal }) | null` — drops amount 0; tie-break per Global Constraints.
- `campaignUnitPrice(rule: CampaignRule, unitPrice: Decimal): Decimal`
- `campaignTargets(rule: CampaignRule, productId: string, categoryPaths: readonly string[]): boolean` — `categories` matches when any product category path contains `/<id>` of a chosen category (sub-categories included).
- `bestCampaign(rules: readonly CampaignRule[], productId: string, categoryPaths: readonly string[], unitPrice: Decimal): { rule: CampaignRule; price: Decimal } | null` — only when price < unitPrice; lowest price wins.
- `couponWindowStatus(c: { isActive: boolean; startsAt: Date | null; endsAt: Date | null; expiresAt: Date | null; usageCount: number; usageLimit: number | null; couponUsageCount: number; couponUsageLimit: number | null }, now: Date): 'ok' | 'expired' | 'not_started' | 'used_up'`
- `localizedLabel(label: Localized, locale: 'ar' | 'fr' | 'en'): string` (EN → FR → AR).

- [ ] **Step 1:** Write tests: `percentage capped` (10% of 50 000 with cap 3 000 → 3 000), `percentage rounds half up` (10% of 1 995 → 200), `fixed never above subtotal` (5 000 on 3 000 → 3 000), `free shipping equals fee` (fee 600 → 600; fee 0 → 0), `min subtotal blocks` (via `pickBasketDiscount` returning null), `largest wins, then priority, then older`, `campaign price rounding` (999 at 20% → 799; fixed 1 500 on 1 000 → 0), `campaign does not stack: lowest wins`, `category campaign covers sub-categories` (path `/a/b`, chosen `b` and chosen `a` both match; chosen `c` does not), `window statuses` (each of the four), `normalizes codes` (re-export check of Task 1 helper used by lookup).
- [ ] **Step 2:** Run `pnpm --filter @nuvora/api exec vitest run src/modules/discounts/discount-rules.spec.ts` → FAIL.
- [ ] **Step 3:** Implement the functions above.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(discounts): discount rules`.

### Task 3: Pricing with campaigns and the basket discount

**Files:**
- Create: `apps/api/src/modules/discounts/discount-lookup.service.ts`, `discounts.module.ts` (exports the lookup), `coupon-guess-limiter.ts`
- Modify: `apps/api/src/modules/pricing/pricing.ts`, `pricing.service.ts`, `pricing.module.ts`; `apps/api/src/modules/cart/cart-view.service.ts` (lines carry `campaign`)
- Test: `apps/api/src/modules/pricing/pricing.spec.ts`, `apps/api/test/pricing.e2e-spec.ts`

**Interfaces:**
- Consumes: Task 2 rules.
- Produces:
  - `DiscountLookupService.liveCampaigns(now: Date): Promise<CampaignRule[]>` (active, not deleted, in window, `appliesTo ≠ 'order'`; short in-process cache ≤ 30 s keyed by minute).
  - `DiscountLookupService.basketCandidates(code: string | null, now: Date): Promise<{ candidates: BasketCandidate[]; coupon: { code: string; status: CouponStatus } | null }>` with `type BasketCandidate = { rule: BasketRule; couponId: string | null; code: string | null }` (automatic ones always; the code's one when its window status is `ok`).
  - `DiscountLookupService.phoneBlock(rule: BasketRule, phoneE164: string): Promise<'first_order_only' | 'already_used' | null>`.
  - `CouponGuessLimiter.allow(ipHash: string): Promise<boolean>` (uses `RATE_LIMIT_STORAGE`, in-memory fallback; 10 per 600 000 ms).
  - `PricingItem.variant.product` gains `categoryPaths: string[]`; `PRICING_VARIANT_SELECT` loads `categories.category.path`.
  - `priceItems(items, defaultWeightGrams, campaigns: readonly CampaignRule[] = [], locale: ContentLocaleKey = 'ar')`; `PricedLine` gains `campaign: (LineCampaign & { discountId: string; value: string; valueType: string; saving: string }) | null`.
  - `PricingService.quote(lines, choice, destination, options: { couponCode?: string; phoneE164?: string; ipHash?: string; locale?: ContentLocaleKey } = {})` → `OrderQuote` gains `discount: AppliedBasketDiscount | null`, `coupon: CheckoutCoupon | null`, where `AppliedBasketDiscount = { rule: BasketRule; couponId: string | null; code: string | null; amount: string; label: string; target: 'order' | 'shipping'; conditional: boolean }`. Without `phoneE164`, rules with phone conditions apply with `conditional: true`; with it, blocked rules are dropped and the reason kept in `coupon.status` for Task 4.

- [ ] **Step 1:** Unit tests in `pricing.spec.ts`: `campaign lowers unit price and keeps basePrice`, `tier and campaign: lower wins`, `subtotal is after campaigns`.
- [ ] **Step 2:** e2e tests in `pricing.e2e-spec.ts` (seed via Prisma): `automatic 10% applies`, `code beats smaller automatic`, `smaller code → better_offer_applied`, `unknown code → unknown`, `expired`, `not_started`, `used_up`, `min_subtotal with missingAmount`, `free_shipping equals fee`, `guessing: 11th unknown code from one IP is ignored`.
- [ ] **Step 3:** Run both → FAIL.
- [ ] **Step 4:** Implement lookup, limiter, pricing changes; cart view returns campaign prices.
- [ ] **Step 5:** Run unit + `cd apps/api; timeout 400 pnpm exec vitest run --config ./vitest.config.e2e.ts test/pricing.e2e-spec.ts test/cart.e2e-spec.ts` → PASS.
- [ ] **Step 6:** Commit `feat(pricing): campaigns and basket discounts`.

### Task 4: Checkout and order creation record discounts

**Files:**
- Modify: `apps/api/src/modules/checkout/checkout.dto.ts` (`couponCode?` on quote and place; `expectedTotal` validated as required by the service when needed), `checkout.service.ts`, `checkout.controller.ts` (pass ip hash)
- Modify: `apps/api/src/modules/orders/order-creation.service.ts` (re-price with code + phone; insert `OrderDiscount` rows with snapshot, `OrderItem.discountAmount/listPrice`, `CouponRedemption`; conditional counter updates), `order-access.service.ts` (public `discounts`)
- Test: create `apps/api/test/checkout-discounts.e2e-spec.ts`

**Interfaces:**
- Consumes: Task 3 `quote(..., options)`.
- Produces: `OrderCreationService.create` draft gains `couponCode?: string`; error `409 { code: 'prices_changed', reason: CouponStatus | 'first_order_only' | 'already_used' | null }`; helper `consumeUse(tx, discountId, couponId): Promise<boolean>` (`updateMany where usageCount < usageLimit OR usageLimit null`, increments).

- [ ] **Step 1:** Write e2e: `quote shows the code discount and token`, `order records OrderDiscount with snapshot, redemption and counters`, `campaign line: unitPrice, listPrice, discountAmount and a line OrderDiscount; discountTotal excludes it`, `first order only: second order from same phone → 409 reason first_order_only`, `per-customer limit → already_used`, `expectedTotal missing with a code → 400`, `last use goes to one order` (two parallel places for `usageLimit 1`: one 201, one 409), `ended campaign re-quotes` (quote, end campaign, place → 409), `codAmount equals total after discount`, `public order view lists discounts`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `test/checkout-discounts.e2e-spec.ts test/checkout.e2e-spec.ts test/order-creation.e2e-spec.ts` → PASS.
- [ ] **Step 5:** Commit `feat(checkout): discount codes and campaign prices on orders`.

### Task 5: Cancellation gives uses back; staff edits recompute

**Files:**
- Modify: `apps/api/src/modules/orders/transition-effects.ts` (`cancel` effect calls `DiscountUsage.release`), `order-edit.service.ts` (recompute basket discount from `OrderDiscount` snapshot; removal warning in preview; release on removal)
- Create: `apps/api/src/modules/discounts/discount-usage.ts` (`release(tx: Tx, orderId: string): Promise<void>` — redemptions `applied → reversed`, decrement both counters not below 0; `recompute(snapshot: OrderDiscountSnapshot, subtotal: Decimal, shippingFee: Decimal): Decimal | 'removed'`)
- Modify: `packages/contracts/src/orders-admin.ts` (edit preview `discountRemoved: boolean`)
- Test: create `apps/api/test/discount-usage.e2e-spec.ts`

- [ ] **Step 1:** Write e2e: `cancel reverses redemption and counters`, `cancel twice does not decrement twice`, `delivered order keeps its use`, `edit recomputes percentage on new subtotal`, `edit uses snapshot` (change discount value after order; edit → old value), `edit below minSubtotal: preview flags discountRemoved, confirm removes row and releases use`, `raising subtotal later does not bring it back`, `added line during edit gets live campaign price`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run with `test/orders-admin.e2e-spec.ts test/order-transitions.e2e-spec.ts` → PASS.
- [ ] **Step 5:** Commit `feat(orders): discount uses on cancel and edit`.

### Task 6: Admin discounts API

**Files:**
- Create: `apps/api/src/modules/discounts/discounts-admin.controller.ts`, `discounts-admin.service.ts`, `discounts-admin.dto.ts`, `campaign-banner.service.ts` (same flow as `CategoryImageService`: sign `campaign-<uuid>`, verify, claim, set `bannerUrl`)
- Modify: `discounts.module.ts`, `apps/api/src/app.module.ts`
- Test: create `apps/api/test/discounts-admin.e2e-spec.ts`

**Interfaces — Produces (routes, spec §8):** `GET /discounts?kind=basket|campaign&status=&method=&q=&page=`, `GET /discounts/:id`, `POST /discounts`, `PATCH /discounts/:id`, `DELETE /discounts/:id` (soft), `POST /discounts/:id/codes` (body `couponInputSchema`; omitted `code` → generated), `PATCH /discounts/:id/codes/:codeId` (`isActive`, `usageLimit`, `expiresAt`, `source`), `GET /discounts/:id/orders?page=`, `POST /discounts/media/signatures`, `PUT /discounts/:id/banner`, `DELETE /discounts/:id/banner`. List stats: `uses` (applied redemptions; campaigns: units on line rows), `sales` (sum `total` of non-cancelled orders with a row for the discount).

- [ ] **Step 1:** Write e2e: `marketing manager creates a code discount with two codes`, `duplicate code → 409 code_taken`, `generated code matches pattern`, `campaign create needs dates and slug; slug taken → 409`, `list status: scheduled/live/ended/stopped/used_up`, `stats count only non-cancelled orders`, `support role without discounts.* → 403`, `delete is soft and keeps order rows`, `banner set from verified upload, foreign folder refused`, `audit rows written`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(api): discounts admin`.

### Task 7: Public catalogue: sale prices, campaign pages, onSale

**Files:**
- Modify: `apps/api/src/modules/catalog-public/public-query.dto.ts` (`campaign?` slug, `onSale?` boolean), `product-cards.service.ts`, `public-products.service.ts` (`sale` block via `DiscountLookupService.liveCampaigns` + `bestCampaign` on the cheapest variant; `compareAtPrice` as list price when higher), `catalog-public.controller.ts` (`GET /catalog/campaigns/:slug`)
- Test: `apps/api/test/catalog-public.e2e-spec.ts` (new cases)

- [ ] **Step 1:** Write e2e: `card shows sale for a live category campaign`, `sale percent from list price`, `compareAtPrice above price counts as onSale`, `campaign=<slug> lists only covered products`, `campaign page 404 when ended, stopped or unknown`, `campaign title falls back EN→FR→AR`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(catalog): sale prices and campaign pages`.

### Task 8: Admin web: discounts and codes

**Files:**
- Create: `apps/web/src/features/discounts/api.ts`, `query.ts`, `discount-form.ts` (draft ↔ input, zod via `discountInputSchema`), `components/discounts-screen.tsx`, `components/discount-sheet.tsx`, `components/codes-panel.tsx`, `discounts.test.ts`
- Create: `apps/web/src/app/[lang]/admin/discounts/page.tsx`
- Create: `apps/web/src/i18n/dictionaries/discounts/{ar,fr,en}.ts`; modify the dictionary index and `features/admin/navigation.ts` (nav `discounts`, `discounts.read`), `config/capabilities.ts` (remove `discounts` from `PLANNED_ADMIN_MODULES`, add to `LIVE_ADMIN_MODULES`)

- [ ] **Step 1:** Unit tests (`discounts.test.ts`): `draft round-trips a percentage with cap`, `free shipping hides value`, `status label per status`, `generated vs typed code payload`.
- [ ] **Step 2:** Run `pnpm --filter web exec vitest run src/features/discounts` → FAIL. **Step 3:** Implement screens (tabs "Discounts" / "Campaigns", the latter filled by Task 9; list with status badge, uses, sales; sheet form; codes panel with add, generate, copy, stop). **Step 4:** Run tests, `tsc`, `eslint` → clean.
- [ ] **Step 5:** Commit `feat(web): discounts admin`.

### Task 9: Admin web: campaigns

**Files:**
- Create: `apps/web/src/features/discounts/campaign-form.ts`, `components/campaigns-tab.tsx`, `components/campaign-sheet.tsx` (target picker: whole store / category tree multi-select from `listCategories` / product search multi-select from the products admin list; banner upload reusing `uploadToStorage`; countdown switch; link to `/offers/<slug>`)
- Test: `apps/web/src/features/discounts/discounts.test.ts` (new cases)

- [ ] **Step 1:** Tests: `campaign draft requires dates`, `slug suggested from FR/AR title via slugify`, `target payload carries only the chosen list`.
- [ ] **Step 2–4:** FAIL → implement → PASS, `tsc`, `eslint`.
- [ ] **Step 5:** Commit `feat(web): campaigns admin`.

### Task 10: Storefront checkout, cart and order pages

**Files:**
- Modify: `apps/web/src/features/checkout/checkout-client.ts`, `model.ts`, `components/checkout-screen.tsx`, `components/order-summary.tsx` (folded "Have a code?" field; discount line; coupon status message; "subject to conditions"; re-quote on 409 with reason message), `features/cart/components/*` (struck base price + campaign label on lines), order and tracking pages (discount lines)
- Modify: `apps/web/src/i18n/dictionaries/{ar,fr,en}.ts` (checkout copy for each coupon status and reason)
- Test: `apps/web/src/features/checkout/checkout.test.ts`

- [ ] **Step 1:** Tests: `message per coupon status`, `409 reason maps to message and re-quote`, `expectedTotal sent when a code is present`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Browser check (AR and FR, light and dark): apply a code, remove it, unknown code, campaign line in cart.
- [ ] **Step 6:** Commit `feat(web): discount codes at checkout`.

### Task 11: Storefront sale badges, countdown, offers page, onSale filter

**Files:**
- Modify: `apps/web/src/features/shop/components/product-card.tsx` (badge `−N%`, struck list price), product page price block (`app/[lang]/(store)/p/[slug]/page.tsx` and its components; countdown when `showCountdown`), `features/shop/shop-params.ts` + `components/shop-filters.tsx` (`onSale` checkbox), `features/shop/catalog-api.ts` (`fetchCampaign`, `campaign`/`onSale` params)
- Create: `apps/web/src/app/[lang]/(store)/offers/[slug]/page.tsx` (banner, title, countdown, then the shop view scoped to the campaign; `notFound()` on 404), `apps/web/src/components/shared/countdown.tsx` (client; ticks each minute, final text when over, `aria-live="off"`)
- Test: `apps/web/src/features/shop/shop.test.ts`

- [ ] **Step 1:** Tests: `onSale round-trips in the URL`, `percent badge text`, `countdown formats days/hours/minutes per locale and stops at zero`.
- [ ] **Step 2–4:** FAIL → implement → PASS; `next build` clean.
- [ ] **Step 5:** Browser check: card badge, product countdown, `/ar/offers/<slug>`, ended campaign 404, RTL and mobile.
- [ ] **Step 6:** Commit `feat(web): sale badges and offers pages`.

### Task 12: Docs and verification

**Files:** `docs/architecture/DISCOUNTS.md` (rules, data, endpoints), `docs/architecture/FRONTEND.md` (module live), `docs/architecture/ORDERS.md` (discount rows on orders).

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** Run web tests, API unit tests, the e2e files touched by Tasks 3–7, `tsc` and `eslint` for both apps, `next build`.
- [ ] **Step 3:** Commit `docs(discounts): discounts and campaigns`.
