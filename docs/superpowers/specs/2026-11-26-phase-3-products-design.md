# Phase 3 — Product catalogue, media, back office, product page and cart

**Status:** awaiting approval · **Date:** 2026-11-26 · **Branch:** `security/phase-0-hardening`

## Intent

NUVORA sells physical products of any kind (fashion, electronics, furniture,
cosmetics, food, appliances…) from one store, mostly cash on delivery in
Algeria. The merchant needs a Shopify-like way to describe any product without
code changes: options that generate variants, each variant with its own price,
SKU and stock; descriptive attributes per category; images and videos.
Shoppers need an excellent product page (the priority) whose "Add to cart"
adds exactly the variant they chose, and a working cart.

## Decisions already taken (by the owner)

- Single store, no tenancy.
- **Content languages: Arabic required** (title, slug, description);
  French and English optional and independent; the storefront falls back to
  Arabic; Arabic is never copied into French or English rows. The existing
  translation tables are kept.
- **Cart included**, as its own module, separate from the catalogue API.
- **Media upload: signed direct upload from the browser to Cloudinary**
  (option A — taken as approved when the owner said "continue"; can still be
  changed at this review).

## Goals

1. Admin catalogue API: products (CRUD, search, filter, sort, paginate,
   publish, bulk status, soft delete), options and values, variants (matrix
   generation, independent price/SKU/stock), categories (tree), dynamic
   attributes, inventory (adjustments with history), media.
2. Cloudinary media: signed uploads, server-side verification, ordering,
   featured image, alt text, variant image, video, safe deletion and orphan
   clean-up.
3. Back office: product list, create, edit (Shopify-like), categories and
   attributes, inventory adjustments.
4. Storefront: product listing (with filters), category pages, **product
   detail page** (gallery, variant selector, price, availability, quantity,
   add to cart, specs, delivery/returns, related, recently viewed), cart page
   and mini-cart. ar/fr/en, RTL, DZD.
5. Public catalogue API exposing only published products and public fields.

## Non-goals (this phase)

- Checkout, orders, stock reservations at order time, returns (the tables
  stay ready; the inventory service is built for them).
- Discounts and coupons, quantity tiers, bundles, reviews (ratings are shown
  only once reviews exist), collections management UI, multi-location stock
  UI (one default location), product import/export.
- "Buy now" (needs checkout): hidden until checkout exists.

## Anti-goals

- A cart that can contain a variant that does not exist, is unpublished, or
  is out of stock without backorder.
- Editing a product's title or price that loses variants' SKUs, stock or
  images.
- Stock changed anywhere but the inventory service, or without a movement row.
- Cost price, exact stock counts or admin metadata in any public response.
- A Cloudinary secret in the browser, or an unverified upload attached to a
  product, or deletion of a file still referenced.
- Hard-coded product fields for one industry.

## What exists (reused, not duplicated)

`products` (status draft|active|archived, `product_type` standard|bundle,
`brand`, `published_at`, soft delete), `product_translations` (per locale:
title, slug unique per locale, description markdown, short description, SEO,
`search_vector` + trigram index), `product_options` / `product_option_values`
(technical name + Arabic/French labels, swatch), `product_variants` (SKU
unique, barcode, price, compare-at, cost, weight, dimensions, one image,
track inventory, allow backorder, active, soft delete),
`variant_option_values`, `product_media` (kind, storage, storage key, url,
alt ar/fr, size, position), `categories` (tree with materialised path) +
translations, `product_categories` (primary flag), `tags`, `collections`,
`related_products`, `inventory_locations`, `inventory_items` (on hand,
reserved, low-stock threshold, generated available), append-only
`stock_movements`, `carts` / `cart_items`. Permissions `products.read|write|
publish|delete`, `inventory.read|adjust`. The current products module is a
non-functional stub (it reads `name`/`slug` on products) and is replaced.

## Approaches considered

| Decision | Chosen | Alternatives and why not |
|---|---|---|
| Media upload | Signed direct browser→Cloudinary upload, verified by the API (Admin API lookup) before it is attached | Upload through the API: simpler, but every file (videos!) crosses the server twice and long uploads time out |
| Price | On variants only; a product without options has one hidden default variant (Shopify model) | Product-level price with variant overrides: two sources of truth |
| Variant editing | Option matrix: the system proposes every combination, the merchant unticks; save matches existing variants by their option-value combination, so IDs, SKUs, stock and images survive | Hand-made variant rows: error-prone, duplicates |
| Description | Markdown (as the schema already states) with a toolbar editor; rendered with a safe renderer (no raw HTML) | Stored HTML: XSS surface |
| Attributes | Definition tables + typed values, attached to categories (inherited by sub-categories) | The existing free `products.attributes` JSON: not filterable, not reusable (left in place, unused) |
| Cart identity | HttpOnly cookie token (`carts.token`), attached to the customer account on sign-in | Browser-only cart: lost, cannot validate stock/price |

## Design

### Schema changes (all additive; one concern per migration; rollbacks)

1. **English labels** where only ar/fr exist: `product_options.name_en`,
   `product_option_values.value_en`, `product_media.alt_en`. (Product and
   category texts already use per-locale rows.)
2. **Merchant product type** `products.type_name` (free text, indexed, e.g.
   "T-shirt", "Smartphone"); `product_type` keeps its internal meaning
   (standard|bundle).
3. **Attributes**: `attribute_definitions` (code unique, kind
   text|number|boolean|select|multiselect, unit, filterable, labels ar
   required / fr / en, position, active), `attribute_options` (per select
   definition: code, labels, position), `category_attributes` (category,
   attribute, required, position), `product_attribute_values` (product,
   attribute, text ar/fr/en, number, boolean; unique per product+attribute),
   `product_attribute_value_options` (selected options). Values are checked
   against the definition's kind in the service.
4. **Media**: `product_media` gains `resource_type` (image|video),
   `format`, `duration_seconds`, `alt_en`; `cloudinary_uploads`
   (public id unique, kind, requested by, created at, attached at) records
   every signed upload so unattached files can be cleaned up.
5. **Inventory**: the non-negative CHECKs already exist (migration 0002,
   `inventory_items_non_negative`); a data migration inserts the default
   location `MAIN` if missing.
6. **Variant combination uniqueness**: a `combination_key` column on
   `product_variants` (sorted option-value ids joined), unique per product
   among non-deleted variants (partial unique index). SKU uniqueness already
   exists.
7. **Cart**: no new table; `carts.customer_account_id` (nullable FK) to
   attach a cart to a customer account.

### Admin API (`@RequirePermissions`)

- `GET /api/products` — search (title/SKU/barcode), filters (status,
  category, type, brand, tag, price range, stock: in/low/out), sort (updated,
  created, title, price, stock), pagination; rows include thumbnail, status,
  variant count, total available stock, price range.
- `POST /api/products`, `GET|PATCH /api/products/:id`, `DELETE` (soft;
  `products.delete`), `POST /api/products/:id/publish|archive`
  (`products.publish`), `POST /api/products/bulk/status|delete`.
- Translations: `PUT /api/products/:id/translations/:locale` (ar required at
  creation; fr/en independent; slug unique per locale).
- Options and variants: `PUT /api/products/:id/options` (options + values),
  `PUT /api/products/:id/variants` (the matrix: list of combinations with
  price/SKU/…; matched by combination key; removed combinations are
  deactivated, or soft-deleted when never sold), `PATCH
  /api/variants/:id`.
- Categories: tree CRUD, move, attributes per category (`products.write`).
- Attributes: definitions and options CRUD; product values set with the
  product.
- Inventory: `POST /api/inventory/adjustments` (variant, delta or new
  quantity, reason, note; `inventory.adjust`), `GET
  /api/inventory/movements` (`inventory.read`), low-stock threshold per
  variant.
- Media: `POST /api/media/signatures` (returns signed params: folder,
  allowed formats, max size, resource type; records a pending upload),
  `POST /api/products/:id/media` (public id → verified on Cloudinary: exists,
  in our folder, allowed format and size, recorded as ours → stored),
  reorder, set featured, alt texts, set variant image, delete.

### Public catalogue API (`@Public`, cached)

`GET /api/catalog/products` (published only: status active and published_at
≤ now; filters: category, price range, in stock, attribute values; sort;
pagination; `locale`), `GET /api/catalog/products/:slug` (slug of any locale;
returns the requested locale with Arabic fallback, the canonical slug per
locale for hreflang, options, active variants with price/compare-at,
`available`/`lowStock` flags but no counts, media, attributes for
specifications, related products), `GET /api/catalog/categories` (tree),
`GET /api/catalog/categories/:slug` + products. Never: cost, exact stock,
internal ids beyond what the cart needs (variant id), drafts.

### Cart API (separate module, `@Public` with its own cookie)

Cookie `nv_cart` (HttpOnly, SameSite=Lax, 60 days) holds the cart token;
mutations require a CSRF header matched to `nv_cart_csrf` (double submit).
`GET /api/cart`, `POST /api/cart/items {variantId, quantity}`, `PATCH|DELETE
/api/cart/items/:id`. Every write re-checks: variant active and not deleted,
product published, quantity ≤ available unless backorder or untracked,
quantity ≤ 20 per line. Prices are always read live (snapshots belong to
checkout). On customer sign-in the guest cart merges into the account cart.

### Inventory service

The only writer of `inventory_items`: each change runs in one transaction
that locks the item row (`FOR UPDATE`), applies the delta (CHECKs refuse
negatives), and inserts a `stock_movements` row (actor, reason, reference).
API for later phases: `reserve`, `release`, `commit` (built and tested now,
used by checkout later).

### Cloudinary

Env: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
(server only), `CLOUDINARY_FOLDER` (default `nuvora`). A `MediaStorage` port
with the Cloudinary adapter (signing, resource lookup, destroy, delivery
URLs with `f_auto,q_auto` and sizes) and a fake for tests. Limits: images
jpg/png/webp/avif ≤ 10 MB, videos mp4/webm ≤ 100 MB. Deletion destroys the
Cloudinary file only when no `product_media` row still references it.
Maintenance deletes uploads never attached after 24 h. Video thumbnails are
derived URLs (no extra column).

### Back office (existing design system, ar/fr/en)

- **Products list**: table (thumbnail, title, status, stock, type,
  categories, price range, variants), search, filters, sort, pagination,
  bulk select → status / delete with confirmation.
- **Product editor** (create and edit, one page, sections like Shopify):
  title/description per language tabs (Arabic first and required), media
  (drag-to-reorder uploads, featured, alt), pricing (default variant or per
  variant), options + variant matrix with per-variant price/SKU/barcode/stock/
  image, inventory, categories, attributes for the selected categories, type,
  brand, tags, SEO per language, status and publishing. Unsaved-changes
  guard.
- **Categories** (tree, drag to reorder, attributes per category),
  **Attributes** (definitions and options), **Inventory** (adjust, history).

### Storefront (ar/fr/en, RTL, DZD)

- `/shop` (listing with filters, sort, pagination), `/shop/c/[slug]`
  (category), `/p/[slug]` (**product page**), `/cart` (cart page), mini-cart
  in the header.
- **Product page**: gallery (large image, thumbnails, zoom, fullscreen,
  video, swipe on mobile), title, brand, price, compare-at with discount %,
  short description, availability, SKU; variant selector (colour swatches,
  size buttons, dropdown for long lists; unavailable combinations disabled;
  selection updates image, price, SKU, availability and the URL
  `?variant=`); quantity; Add to cart (the selected variant id, refused by
  the API if unavailable); delivery and returns information (from the
  existing content pages); description; specifications (attributes);
  related products (related table, else same category); recently viewed
  (browser storage); sticky purchase bar on mobile; Product structured data,
  Open Graph, hreflang; Cloudinary responsive images, lazy loading.

## Rules settled after the builder check (my calls)

1. **Options and variants are saved in one atomic call**
   (`PUT /api/products/:id/variants` carries options, values and the matrix).
   - *Adding an option*: every existing variant keeps its identity (id, SKU,
     stock, image) and takes the first value of the new option; the merchant
     can change it in the matrix before saving. The hidden default variant
     becomes the first combination the same way.
   - *Removing an option*: variants whose combinations merge keep the first
     one (by position) with its identity; the others are dropped. A dropped
     variant that still has stock blocks the save with a clear message until
     its stock is adjusted to zero; one that was ever sold is soft-deleted,
     never hard-deleted.
   - *Removing a value*: same rule for the variants that used it. Option
     values are hard-deleted only when no remaining variant (live or
     soft-deleted) references them; otherwise they are hidden.
2. **Stock in the matrix** needs `inventory.adjust` in addition to
   `products.write`. Each edit becomes an inventory adjustment through the
   inventory service ("set quantity", reason `correction`); the starting
   stock of a new variant is reason `received`. Without `inventory.adjust`
   stock is shown read-only (with `inventory.read`) or hidden.
3. **Storefront filters** are a fixed list (the category's filterable
   attributes, price range, availability), without counts. Facets with counts
   are a later improvement.
4. **URLs and missing translations**: slugs are Latin, lowercase, hyphenated
   (generated from the title, editable), in every language, which is easier to
   share. `/fr/p/<slug>` resolves the French slug first, then the Arabic one.
   A product without a French translation shows its Arabic content inside the
   French site (content marked `lang="ar" dir="rtl"`), is not indexed in
   French, and hreflang lists only existing translations. A slug from another
   language redirects (308) to that language's own slug.
5. **Invalid cart lines** are kept and flagged on read (`unavailable`,
   `quantityReduced`). Quantities are capped to what is available. Lines that
   are flagged cannot be bought (enforced again at checkout later).
6. **Signed-in customers**: their cart belongs to their account and follows
   them across devices. Cart endpoints accept an optional customer token; when
   a customer session starts (password, verification or Google), the web app
   calls `POST /api/cart/claim` to merge the guest cart: quantities add up,
   capped at 20 and by stock. Signing out keeps the account cart and clears
   the guest cookie.
7. **Required fields**: a draft needs only the Arabic title and slug.
   Publishing needs the Arabic description, at least one active variant with a
   price, and the category's required attributes. Removing a category from a
   product deletes the values of attributes no longer applicable.
8. **Scope**: related products are managed in the editor (pick up to 12; the
   same-category fallback covers products without a choice). Storefront text
   search is included (`q` on the public list, using the existing
   `search_vector`). Scheduled publishing is out of scope: publish now or
   unpublish.

## Testing

As requested: product CRUD, variants (creation, update keeping identity,
duplicate combination refused), SKU uniqueness, categories and attributes,
Cloudinary validation (fake), inventory transactions (no negative, movement
per change, concurrent adjustments), publishing and public visibility (no
cost, no drafts), authorization per endpoint, product detail API, cart
correctness (variant, stock, published), web unit tests for the variant
selector and add-to-cart payload. Type checks, lint, unit, e2e, builds.

## Configuration you will need

A Cloudinary account (free plan is enough to start): cloud name, API key and
API secret in `.env`. Until they are set, media endpoints answer 503
"media storage not configured" and everything else works.

## Left to the builder

Library choices (markdown editor/renderer, Cloudinary SDK or plain HTTP,
gallery/zoom), exact component split, caching durations, file layout
following the existing modules, the order of tasks in the plan.
