# Homepage Merchandising Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two new homepage section kinds — a campaign spotlight and a product row (best sellers, on sale, category, hand-picked) — built, placed and scheduled from the existing homepage admin.

**Architecture:** New kinds in the typed-config system of the content module (zod schema in `@nuvora/validation`, union member in `@nuvora/contracts`, resolver in `PublicHomeService`, one storefront component and one admin form per kind). Product cards always come from the public catalogue (`GET /catalog/products`), which gains a `best_selling` sort and an `ids` filter.

**Tech Stack:** NestJS + Prisma 6 (PostgreSQL, raw SQL card query), Next.js App Router (server components, `'use cache'`), zod 4, vitest, Tailwind v4, Base UI.

**Spec:** `docs/superpowers/specs/2026-12-09-homepage-merchandising-design.md`

## Global Constraints

- Kinds: `campaign_spotlight`, `product_rail`; both may repeat (not in `SINGLETON_KINDS`).
- `count` 4..12, default 8 (reuse `NEW_ARRIVALS_COUNT`); `productIds` 1..24 unique uuids; `ids` query param up to 24.
- Rail sources: `best_sellers` | `on_sale` | `category` | `picked`. `categoryId` only with `category` (required there); `productIds` only with `picked` (required there).
- Best sellers: sum of `order_items.quantity` over orders created in the last 30 days whose status is not `cancelled`, `failed_delivery`, `returning`, `returned`; highest first, then newest.
- Every row query passes `inStock=true`. 0 products → section not rendered (spotlight too); 1–3 → grid of that many; ≥4 → the new-arrivals row layout.
- A campaign is choosable when `method = automatic`, `appliesTo ∈ {store, categories, products}`, `slug` and `endsAt` set, `deletedAt` null. Shown only while live.
- Content editors never need `discounts.read` or `products.read`: option lists live under `content/sections/*-options` with `content.read`.
- Store closed (`STOREFRONT_FEATURES.catalog` off) hides both kinds.
- Repo rules: no magic numbers, no new loops/switch (existing kind switches only gain cases), explicit return types, regex with example comment, RTL first, light/dark, one commit per task ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, never stage `.agents/ .claude/ .mcp.json skills-lock.json`, never push.

## Review Focus

1. A rail whose category is later deactivated, or a picked product later unpublished → the section/card silently drops, the homepage still renders (Task 3 e2e `rail with a hidden category is left out`; Task 2 e2e `ids drops unpublished`).
2. A spotlight whose campaign is scheduled, stopped, ended or deleted → left out of `/content/home` (Task 3 e2e `spotlight only while its campaign is live`).
3. Best sellers counting a refused parcel → excluded (Task 2 e2e `best_selling ignores cancelled, refused, returned and old orders`).
4. A picked row's order → exactly the staff order, not newest (Task 2 e2e `ids keeps the given order without sort`).
5. Saving a rail with the wrong field for its source (e.g. `productIds` on `best_sellers`) → 400 with the field path (Task 1 spec `rail fields must match the source`).

---

### Task 1: Kinds, schemas and contracts

**Files:**
- Modify: `packages/validation/src/content.ts` (SECTION_KINDS, `PRODUCT_RAIL_SOURCES`, `RAIL_PRODUCT_IDS = { min: 1, max: 24 }`, two schemas, `imagePublicIds` cases returning `[]`)
- Modify: `packages/contracts/src/catalog-public.ts` (`PUBLIC_PRODUCT_SORTS` gains `'best_selling'`)
- Modify: `packages/contracts/src/content.ts` (two `PublicSection` members, `ContentCampaignOption`, `ContentProductOption`)
- Modify: web exhaustive maps so the app compiles: `features/content/storefront/home-sections.tsx` RENDERERS (render `null` for now), `home/forms/section-sheet.tsx`, `home/kind-gallery.tsx`, `home/forms/section-draft.ts` (EMPTY + draft types), content dictionaries `kinds` copy (en/fr/ar)
- Test: `apps/api/src/modules/content/content-schemas.spec.ts`

**Interfaces:**
- Produces (validation):
  - `PRODUCT_RAIL_SOURCES = ['best_sellers','on_sale','category','picked'] as const`, `type ProductRailSource`
  - `SectionConfig<'campaign_spotlight'> = { campaignId: string; title?: Localized; count: number }`
  - `SectionConfig<'product_rail'> = { title: Localized; source: ProductRailSource; categoryId?: string; productIds?: string[]; count: number; seeAll: boolean }` (`seeAll` default `true`)
- Produces (contracts):
  - `PublicSection` member `{ kind: 'campaign_spotlight'; title: string; campaign: PublicCampaign; count: number }`
  - `PublicSection` member `{ kind: 'product_rail'; title: string; source: ProductRailSource; count: number; seeAll: boolean; categorySlug: string | null; productIds: string[] }`
  - `ContentCampaignOption = { id: string; name: string; slug: string; status: 'scheduled' | 'live' | 'ended' | 'stopped'; startsAt: string | null; endsAt: string }`
  - `ContentProductOption = { id: string; title: string; slug: string; status: string; imageUrl: string | null }`

- [ ] **Step 1: Write failing tests** in `content-schemas.spec.ts`:
  - `spotlight needs a campaign id and a count in bounds`: `{campaignId: uuid}` parses with `count: 8`; `count: 3` and `count: 13` fail at path `count`; missing `campaignId` fails.
  - `rail fields must match the source`: `category` without `categoryId` fails at `categoryId`; `best_sellers` with `productIds` fails at `productIds`; `picked` with `[]` fails at `productIds`; `picked` with a duplicate id fails; `picked` with 25 ids fails; `on_sale` minimal parses with `seeAll: true, count: 8`.
  - `new kinds may repeat`: `SINGLETON_KINDS` contains neither.
- [ ] **Step 2:** `cd apps/api && pnpm exec vitest run src/modules/content/content-schemas.spec.ts` → FAIL (unknown kind).
- [ ] **Step 3:** Implement the schemas (cross-field rules with `superRefine`, paths `categoryId` / `productIds`), contracts, and the compile-only web entries; `pnpm --filter @nuvora/validation build && pnpm --filter @nuvora/contracts build`.
- [ ] **Step 4:** Spec passes; `pnpm exec tsc --noEmit -p tsconfig.json` (api) and `cd apps/web && pnpm exec tsc --noEmit` clean; web tests pass.
- [ ] **Step 5: Commit** `feat(content): campaign spotlight and product row kinds`.

### Task 2: Catalogue `best_selling` sort and `ids` filter

**Files:**
- Modify: `apps/api/src/modules/catalog-public/product-cards.service.ts` (`ORDER_BY.best_selling`, sold-units join), `public-query.dto.ts` (`ids?: string[]`, `@IsUUID('all', {each})`, `@ArrayMaxSize(24)`), `public-products.service.ts` (ids → `p.id = ANY`, keep given order when `ids` and no `sort`)
- Test: `apps/api/test/catalog-public.e2e-spec.ts`

**Interfaces:**
- Produces: `GET /catalog/products?sort=best_selling`, `GET /catalog/products?ids=<uuid>&ids=<uuid>`; `export const BEST_SELLER_DAYS = 30`; `export const NOT_SOLD_STATUSES = ['cancelled','failed_delivery','returning','returned'] as const`.

- [ ] **Step 1: Failing e2e tests** (describe `merchandising queries`):
  - `best_selling ranks by units sold in 30 days`: products A (3 units), B (5 units), C (none, newest) → order `B, A, C`.
  - `best_selling ignores cancelled, refused, returned and old orders`: 10 units of A on one order each with status `cancelled`, `failed_delivery`, `returning`, `returned`, and one `delivered` order created 31 days ago → A ranks as unsold (after B with 1 unit).
  - `ids keeps the given order without sort`: `ids=[C, A, B]` → slugs `C, A, B`; `total` 3.
  - `ids drops unpublished`: a draft product id in `ids` is absent; no error.
  - `ids with sort applies the sort`: `ids=[C,A,B]&sort=price_asc` → price order.
  - `more than 24 ids → 400`.
- [ ] **Step 2:** `cd apps/api; timeout 400 pnpm exec vitest run --config ./vitest.config.e2e.ts test/catalog-public.e2e-spec.ts` → FAIL.
- [ ] **Step 3:** Implement: in the card CTE, `LEFT JOIN (SELECT oi.product_id, SUM(oi.quantity) AS sold FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.created_at > now() - interval '30 days' AND o.status NOT IN (...) GROUP BY oi.product_id)` (`order_items.product_id` exists, nullable) only when the sort is `best_selling` (other sorts keep today's SQL); `ORDER BY COALESCE(sold,0) DESC, s.published_at DESC`. For `ids` without `sort`, run the query then reorder like `byIds`.
- [ ] **Step 4:** e2e file green (all 17 existing + new).
- [ ] **Step 5: Commit** `feat(catalog): best-selling sort and product ids filter`.

### Task 3: Content API — resolve, validate, option lists

**Files:**
- Modify: `apps/api/src/modules/content/content.module.ts` (import `DiscountsModule`), `public-home.service.ts` (resolve both kinds; spotlight via lookup; rail category via `categoryTiles`), `sections.service.ts` (`check` verifies a spotlight's campaign is choosable → 400 `invalid_section` issue path `campaignId`; `campaignOptions()`, `productOptions(q)`), `sections.controller.ts` (`GET content/sections/campaign-options`, `GET content/sections/product-options?q=`, both `content.read`)
- Modify: `apps/api/src/modules/discounts/discount-lookup.service.ts` (`liveCampaignById(id, now): Promise<LiveCampaignPage | null>`, same conditions as `liveCampaignPage`), and export the campaign status helper used by the admin list (`statusOf`) for `campaignOptions`
- Test: `apps/api/test/content-sections.e2e-spec.ts`

**Interfaces:**
- Consumes: Task 1 types; `DiscountLookupService.liveCampaignPage` shape `LiveCampaignPage`.
- Produces: `/content/home` members as in Task 1; `GET content/sections/campaign-options → ContentCampaignOption[]` (choosable campaigns, newest first); `GET content/sections/product-options?q= → ContentProductOption[]` (max 20, title or slug search in AR/FR/EN, published and draft, newest first).

- [ ] **Step 1: Failing e2e tests:**
  - `spotlight only while its campaign is live`: one spotlight per campaign state (live, scheduled, stopped, ended, soft-deleted) → `/content/home?locale=fr` holds only the live one, with `campaign.slug`, `title` from the campaign's FR title, and an override title when set.
  - `spotlight must reference a choosable campaign`: POST with a basket discount id → 400, issue path `campaignId`; with an unknown uuid → 400.
  - `rail answers its source and category slug`: `category` rail → `categorySlug` in the visitor's locale; `picked` → `productIds` in order.
  - `rail with a hidden category is left out`: category deactivated → section absent; other sections present.
  - `option lists need content.read`: a user without content permissions → 403 on both; with `content.read` → 200; campaign-options excludes basket discounts.
- [ ] **Step 2:** run that e2e file → FAIL.
- [ ] **Step 3:** Implement; the two existing switches (`resolve`, `imagePublicIds`) gain cases. `resolve` becomes async-aware: resolve spotlights before the synchronous map (prefetch the live campaigns by id into a `Map`, like `categoryTiles`), then drop `null` results.
- [ ] **Step 4:** content-sections, content-pages and catalog-public e2e green; API unit suite green.
- [ ] **Step 5: Commit** `feat(content): spotlight and product rows on the home API`.

### Task 4: Storefront sections

**Files:**
- Create: `apps/web/src/features/content/storefront/sections/product-rail-section.tsx`, `sections/campaign-spotlight-section.tsx`, `features/content/storefront/merchandising.ts` (pure helpers)
- Modify: `features/shop/catalog-api.ts` (no change needed if `fetchProducts` accepts the new keys — check `QueryValue`), `features/storefront/components/home-catalog.tsx` (extract the row markup of `NewArrivals` into `ProductRow({ cards, title, headingId, href, action })` reused by all three), `storefront/home-sections.tsx` (RENDERERS), `storefront/home-layout.ts` (both kinds in the catalogue-only set and the card set), storefront dictionaries (`home.allOffers`)
- Test: `apps/web/src/features/content/storefront/home-sections.test.ts`

**Interfaces:**
- Produces (`merchandising.ts`):
  - `railQuery(section: ProductRailSectionData, locale: Locale): Record<string, QueryValue>` — always `inStock: true`, `pageSize` = count (picked: `ids.length`), source map: `best_sellers → {sort:'best_selling'}`, `on_sale → {onSale:true}`, `category → {category: slug}`, `picked → {ids}`
  - `seeAllHref(section, locale): string | null` — `/shop`, `/shop?onSale=1`, `/shop/c/<slug>`, `null` (picked or `seeAll=false`)
  - `rowLayout(count: number): 'hidden' | 'grid' | 'row'` — 0 / 1–3 / ≥4
- [ ] **Step 1: Failing tests:** `railQuery per source` (exact objects, `inStock: true` in all four, picked uses ids length), `see-all link per source and switch`, `row layout by product count` (0→hidden, 1→grid, 3→grid, 4→row), `closed store hides the new kinds` (`visibleSections(..., false)` drops them).
- [ ] **Step 2:** `cd apps/web && pnpm exec vitest run src/features/content` → FAIL.
- [ ] **Step 3:** Implement helpers and components. Spotlight: banner image (CloudImage, `alt=""`) or the brand band with the title; `Countdown` when `showCountdown`; product row via `fetchProducts({campaign: slug, inStock: true, pageSize: count})`; returns `null` when no product; "All offers" link to `/offers/<slug>`. Grid layout for 1–3 uses the same card width as the row. Skeleton = `HomeSectionSkeleton`.
- [ ] **Step 4:** web tests, tsc, eslint (changed paths) green.
- [ ] **Step 5: Commit** `feat(web): spotlight and product rows on the homepage`.

### Task 5: Admin forms

**Files:**
- Create: `features/content/home/forms/campaign-spotlight-form.tsx`, `forms/product-rail-form.tsx`, `forms/product-picker.tsx` (search via product-options, ordered list with up/down/remove), `forms/rail-preview-count.tsx` ("shows N products now")
- Modify: `forms/section-draft.ts` (drafts, `toDraft`/`toConfig` round-trip; `categoryId`/`productIds` cleared when the source changes), `forms/section-sheet.tsx`, `kind-gallery.tsx` (two schematic previews), content `api.ts` (`campaignOptions()`, `productOptions(q)`, react-query keys), content dictionaries en/fr/ar
- Test: `apps/web/src/features/content/home/forms/forms.test.ts`

**Interfaces:**
- Consumes: Task 3 endpoints; Task 4 `railQuery` for the preview count (client fetch of `/api/catalog/products` with the same query and `pageSize: 1`, reading `total`).
- [ ] **Step 1: Failing tests:** `rail draft drops fields of other sources` (switching `picked → on_sale` sends no `productIds`), `rail draft round-trips each source`, `form problems per source` (category without a choice → error on `categoryId` in the form's copy; picked with none → error on `productIds`), `spotlight draft needs a campaign`.
- [ ] **Step 2:** run web tests → FAIL.
- [ ] **Step 3:** Implement. Campaign select shows name, status badge and dates; ended/stopped options stay selectable but marked. Category picker reuses the collection tiles' `category-options` query (inactive categories disabled). Count field hidden for `picked`. Preview line: "Shows {count} products now" / "Shows nothing now: this row will be hidden".
- [ ] **Step 4:** web tests, tsc, eslint green.
- [ ] **Step 5: Commit** `feat(web): admin forms for spotlight and product rows`.

### Task 6: Docs and verification

**Files:** `docs/architecture/FRONTEND.md` (integration map rows), content module notes in `docs/architecture/CATALOG.md` (`best_selling`, `ids`), spec status line.

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** Web tests, API unit, e2e `catalog-public` + `content-sections` + `content-pages` (one run at a time), tsc + lint both apps, `next build`.
- [ ] **Step 3:** Browser (owner already signed in on the dev DB): add a spotlight on the test campaign and a best-sellers row and an on-sale row from the admin; homepage AR/FR, light/dark, mobile width; a row with 0 products hidden; spotlight gone after stopping the campaign (within the cache life).
- [ ] **Step 4: Commit** `docs(content): homepage merchandising`.
