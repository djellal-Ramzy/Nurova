# Phase 3 — Products, Variants, Media, Product Page and Cart — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Shopify-like catalogue (products, options, variant matrix, categories, dynamic attributes, inventory, Cloudinary media), its back office, a public catalogue API, the storefront listing and product page, and a working cart.

**Architecture:** Reuse the existing catalogue tables; add only what is missing through additive migrations. NestJS modules: `catalog-admin` (products, variants, categories, attributes), `inventory`, `media` (Cloudinary behind a `MediaStorage` port), `catalog-public`, `cart`. Next.js: admin pages under `/admin/products|categories|attributes`, storefront `/shop`, `/shop/c/[slug]`, `/p/[slug]`, `/cart`.

**Tech Stack:** NestJS 12, Prisma 6.19 / PostgreSQL 18, Vitest + supertest; Next.js 16 (cacheComponents), React 19, TanStack Query, RHF + Zod 4; Cloudinary (signed uploads, Admin API over HTTP).

**Spec:** `docs/superpowers/specs/2026-11-26-phase-3-products-design.md` (approved 2026-11-26).

## Global Constraints

- Single store; TypeScript only; repo patterns hook (no magic numbers, commented regexes, no nested ternaries, no raw loops, no `.then`, no `switch`).
- Arabic content required (title, slug; description at publish); fr/en optional, never copied from Arabic; storefront falls back to Arabic.
- Slugs: Latin lowercase, hyphenated, ≤ 120 chars, unique per locale.
- Migrations additive, one concern each, `rollback.sql` each, applied with `migrate deploy` (test via global setup, then dev); dev data preserved.
- Every route declares one access marker; admin routes use `products.read|write|publish|delete`, `inventory.read|adjust`.
- Stock changes only through `InventoryService`, each with a `stock_movements` row in the same transaction.
- Public responses never contain cost, exact stock, drafts, deleted rows or admin metadata.
- Money as decimal strings in responses ("4500.00"), DZD.
- ar/fr/en with RTL in every page; no mock data.

## Review Focus

1. A product edited (title, price, category) after variants exist — every variant keeps id, SKU, stock and image. Test in Task 5.
2. Two concurrent stock adjustments on one variant — both recorded, final quantity correct, never negative. Test in Task 2.
3. A draft, archived, deleted or future product requested through the public API or added to the cart — 404 / refused. Tests in Tasks 9 and 10.
4. A Cloudinary public id outside our folder, of a forbidden format or too big, or never signed by us — refused when attaching. Test in Task 8.
5. A French page for a product without French translation — Arabic content, not indexed, canonical to the Arabic URL. Tests in Tasks 9 and 15.

---

## Part A — Schema and catalogue API

### Task 1: Schema migrations
Migrations, each with rollback: `0014_catalog_english_labels` (`product_options.name_en`, `product_option_values.value_en`, `product_media.alt_en`), `0015_product_type_name` (`products.type_name` + index), `0016_attributes` (`attribute_definitions`, `attribute_options`, `category_attributes`, `product_attribute_values`, `product_attribute_value_options`, CHECK on kind), `0017_media_cloudinary` (`product_media.resource_type|format|duration_seconds`, `cloudinary_uploads`), `0018_variant_combination_key` (column + partial unique `(product_id, combination_key) WHERE deleted_at IS NULL`), `0019_default_inventory_location` (insert `MAIN` if absent), `0020_cart_customer_account` (`carts.customer_account_id` FK + index).
- [ ] Failing tests in `test/database.e2e-spec.ts`: new tables usable by the app role; duplicate combination refused; deleted variant frees its combination; `MAIN` location exists.
- [ ] Implement, generate client, run, apply to dev, re-count dev rows. Commit `feat(db): catalogue schema additions`.

### Task 2: Inventory service
`apps/api/src/modules/inventory/{inventory.service.ts,inventory.controller.ts,inventory.module.ts}`. `adjust({variantId, delta? | setTo?, reason, note?, actorId, referenceType?, referenceId?}, tx?)`, `reserve/release/commit(variantId, qty, reference, tx)`, `levels(variantIds)`. Row lock `FOR UPDATE` on the inventory item (created on demand at `MAIN`). Routes: `POST /api/inventory/adjustments` (`inventory.adjust`), `GET /api/inventory/movements?variantId=` (`inventory.read`), `PATCH /api/inventory/items/:variantId {lowStockThreshold}`.
- [ ] Tests: movement per change; negative refused (409); `setTo` records the difference; 10 concurrent +1 adjustments end at +10 with 10 movements (RF 2); reserve > available refused unless backorder.
- [ ] Implement, run, commit `feat(inventory): transactional stock service`.

### Task 3: Categories and attributes API
`apps/api/src/modules/catalog-admin/categories/*`, `attributes/*`. Categories: list tree, create (Arabic name and slug required), update (translations per locale), move (re-parent, recompute `path` for the subtree, refuse cycles), delete (refuse with children or products unless `force` re-parents), attributes per category (inherited from ancestors on read). Attributes: definitions CRUD (code unique, kind, unit, filterable, labels), options CRUD for select kinds.
- [ ] Tests: tree order; slug unique per locale; cycle refused; path recomputed; inherited attributes; permission `products.write`.
- [ ] Implement, commit `feat(catalog): categories and attribute definitions`.

### Task 4: Products core API
Replace `modules/products` with `catalog-admin/products/*`. Create (Arabic title + slug; creates the hidden default variant with price 0 inactive until priced), get (full admin view), patch (type name, brand, tags, categories with primary, related up to 12), `PUT /translations/:locale`, publish/archive (`products.publish`, publish validation per spec), soft delete (`products.delete`), bulk status/delete, list (search title/SKU/barcode via trigram + tsvector, filters status/category/type/brand/tag/price/stock, sort, pagination).
- [ ] Tests: create needs Arabic; fr/en independent; slug collision 409; publish refused without description/price/required attributes; list filters and sort; soft-deleted hidden; permissions per action.
- [ ] Implement, commit `feat(catalog): products API`.

### Task 5: Options and variant matrix
`PUT /api/products/:id/variants` (atomic: options with values and labels, matrix rows `{combination: valueRefs[], sku, barcode, price, compareAtPrice, costPrice, weight, dims, trackInventory, allowBackorder, isActive, imageMediaId, stock?}`), `PATCH /api/variants/:id`. Rules from the spec section "Rules settled" 1–2. Stock fields require `inventory.adjust`.
- [ ] Tests: 3×4 generates 12; unticked combinations not created; adding an option keeps identities (RF 1); removing an option merges and blocks when dropped stock > 0; sold variant soft-deleted; duplicate SKU 409; duplicate combination 409; stock without `inventory.adjust` 403; stock edits create movements.
- [ ] Implement, commit `feat(catalog): options and variant matrix`.

### Task 6: Product attribute values
`PUT /api/products/:id/attributes` with values checked against definitions (kind, options, required at publish); values of attributes no longer applicable removed when categories change.
- [ ] Tests: wrong kind 400; select option from another definition 400; category removal drops values.
- [ ] Implement, commit `feat(catalog): product attribute values`.

## Part B — Media

### Task 7: Media storage port and Cloudinary adapter
`apps/api/src/modules/media/{media-storage.ts,cloudinary-media-storage.ts,media.module.ts}`; env `CLOUDINARY_CLOUD_NAME|API_KEY|API_SECRET|FOLDER`; disabled storage answers 503. Signing (SHA-1 of sorted params + secret, per Cloudinary), resource lookup (`GET /resources/:type/upload/:public_id`), destroy, delivery URL builder (`f_auto,q_auto`, widths). Test fake `test/support/fake-media-storage.ts`.
- [ ] Unit tests: signature matches Cloudinary's documented example; URL builder; lookup maps fields; secret never in errors.
- [ ] Implement, commit `feat(media): Cloudinary storage adapter`.

### Task 8: Media endpoints
`POST /api/media/signatures {kind}`, `POST /api/products/:id/media {publicId}`, `PATCH /api/products/:id/media/order`, `PATCH /api/media/:id {alt*, featured}`, `DELETE /api/media/:id`, variant image via Task 5. Orphan clean-up in maintenance (unattached > 24 h; destroy only if unreferenced).
- [ ] Tests (fake): attach unsigned/foreign-folder/wrong-format/too-big refused (RF 4); attach once; order and featured; delete keeps file still referenced; orphan purge.
- [ ] Implement, commit `feat(media): signed uploads and product media`.

## Part C — Public API and cart

### Task 9: Public catalogue API
`apps/api/src/modules/catalog-public/*`: `GET /api/catalog/products` (published only, `q`, category, price, availability, attributes, sort, page, `locale`), `GET /api/catalog/products/:slug?locale=` (fallback and redirect info, hreflang slugs, options, active variants with availability flags, media URLs, specifications, related), `GET /api/catalog/categories`, `GET /api/catalog/categories/:slug`. Cache-Control headers.
- [ ] Tests: drafts/archived/deleted/future 404 (RF 3); no cost or stock counts in any body; French fallback flags (RF 5); slug from another locale returns the canonical slug; filters; search.
- [ ] Implement, commit `feat(catalog): public catalogue API`.

### Task 10: Cart module
`apps/api/src/modules/cart/*`: cookies `nv_cart` + `nv_cart_csrf`, `GET /api/cart`, `POST /api/cart/items`, `PATCH|DELETE /api/cart/items/:id`, `POST /api/cart/claim` (customer token). Rules from the spec ("Cart API", "Rules settled" 5–6).
- [ ] Tests: add exact variant; unpublished/inactive/out-of-stock refused (RF 3); backorder allowed; ≤ 20 per line; CSRF required; invalid lines flagged on read; claim merges and caps; cart follows the account.
- [ ] Implement, commit `feat(cart): cart API`.

## Part D — Back office

### Task 11: Products list page
`/admin/products`: table, search, filters, sort, pagination, bulk status/delete with confirmation; nav item (`products.read`).
- [ ] Web tests: query building from filters; bulk actions hidden without permissions. Build, commit.

### Task 12: Product editor
`/admin/products/new`, `/admin/products?product=<id>` (editor): language tabs (Arabic first), markdown editor with toolbar, media uploader (signature → Cloudinary → attach; drag reorder), options and matrix (combination preview, per-variant fields, unticking), stock (by permission), categories, attributes, type, brand, tags, related, SEO, status/publish, unsaved-changes guard.
- [ ] Web tests: combination generation; matrix diff keeps ids; payload shape; publish errors mapped. Build, commit.

### Task 13: Categories, attributes and inventory pages
`/admin/categories` (tree, move, attributes), `/admin/attributes`, inventory adjustment dialog and movement history in the editor.
- [ ] Web tests: tree building; attribute form per kind. Build, commit.

## Part E — Storefront

### Task 14: Listing, categories and search
`/shop` (filters, sort, pagination, search), `/shop/c/[slug]` → query param route if needed by cacheComponents; product cards with Cloudinary responsive images.
- [ ] Web tests: filter ↔ URL params. Build, commit.

### Task 15: Product detail page
`/p/[slug]` (or query-param fallback if cacheComponents forbids dynamic params): gallery (zoom, fullscreen, video, swipe), variant selector (swatches/buttons/select; disabled combinations; image/price/SKU/availability/URL update), quantity, add to cart, delivery/returns, description (safe markdown), specifications, related, recently viewed, sticky mobile bar, JSON-LD, Open Graph, hreflang, noindex for fallback languages.
- [ ] Web tests: variant resolution from selections; disabled combinations; add-to-cart payload is the selected variant; fallback metadata. Build, commit.

### Task 16: Cart page and mini-cart
Cart client (cookie + CSRF header), `/cart` (lines, flags, quantity, remove, totals), header mini-cart with count, claim after customer sign-in.
- [ ] Web tests: CSRF header; flagged lines disable checkout. Build, commit.

### Task 17: Documentation and final verification
`docs/architecture/CATALOG.md`, Cloudinary setup in `docs/architecture/MEDIA.md`, `.env.example`; full verification (api tsc/oxlint/unit/e2e/build, database, web tsc/eslint/unit/build); independent review; fixes test-first. No merge, no push.
