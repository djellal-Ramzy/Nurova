# Catalogue

Products, variants, categories, attributes, stock, the public catalogue and
the cart. Design: `docs/superpowers/specs/2026-11-26-phase-3-products-design.md`.

## Languages

Arabic is required (product title, slug and, to publish, description;
category name and slug; attribute and option labels). French and English are
optional and independent: nothing is copied from Arabic. A page asked in a
language the product lacks shows the Arabic texts (`contentLocale: "ar"`),
is not indexed in that language, and lists in hreflang only the languages
that exist. Slugs are Latin (`a-z`, digits, single hyphens), unique per
language; a slug of another language redirects (308) to the language's own.

## Model

| Table | Holds |
| --- | --- |
| `products` | status `draft`/`active`/`archived`, merchant type (`type_name`), brand, `published_at`, soft delete |
| `product_translations` | per language: title, slug, Markdown description, short description, SEO |
| `product_options`, `product_option_values` | options (Size, Colour…) with labels per language and swatch colours |
| `product_variants` | SKU (unique), barcode, price, compare-at, cost (never public), weight, image, `combination_key` (unique among live variants) |
| `categories` (+ translations) | tree; `path` holds ancestor ids (`/<root>/<child>`) |
| `attribute_definitions`, `attribute_options`, `category_attributes`, `product_attribute_values` | specifications and filters, offered per category and inherited by sub-categories |
| `inventory_items`, `stock_movements`, `stock_reservations` | stock at the default `MAIN` location; every change has a movement |
| `product_media`, `cloudinary_uploads` | images and videos on Cloudinary (see MEDIA.md) |
| `carts`, `cart_items` | guest cart (cookie token) or account cart |

Migrations 0014–0020 add the phase's columns and tables; each has a
`rollback.sql`. No existing data is changed.

## Rules

- **A product always has a variant.** Created with a hidden default variant
  (price 0, inactive). Options turn it into a matrix.
- **Variant identity survives edits.** `PUT /api/products/:id/variants` saves
  options and matrix atomically. A row keeps the variant it names, or the one
  with its combination. Adding an option keeps every variant on the new
  option's first value; removing one merges variants onto the first. A
  removed variant that still has stock blocks the save; one with history
  (movements, orders, carts) is soft-deleted and its SKU freed; others are
  deleted.
- **Stock changes only through `InventoryService`** (row lock, refuses going
  under what is reserved, one movement per change). Stock typed in the matrix
  needs `inventory.adjust`: a count for existing variants (`correction`), the
  starting stock of new ones (`received`).
- **Publishing** needs the Arabic description, an active variant with a price
  above 0 and the required attributes of the product's categories. The API
  answers `409 publish_requirements` with `missing`.
- **Public = active, published (not in the future), not deleted.** Public
  bodies never carry cost prices, stock counts or status; availability is a
  flag (`available`, `lowStock`).
- **Cart**: at most 20 per line; refused when the variant is not for sale or
  the stock is short (the count is never revealed). Reads re-check every line
  (`unavailable`, `quantity_reduced`) and price live.

## API

Back office (`/api`, staff token):

| Route | Permission |
| --- | --- |
| `GET /products` (search, filters, sort, pages), `GET /products/:id` | `products.read` |
| `POST /products`, `PATCH /products/:id`, `PUT /products/:id/translations/:locale`, `DELETE …/translations/:locale` | `products.write` |
| `PUT /products/:id/variants` (stock fields also need `inventory.adjust`), `PATCH /variants/:id`, `PUT /products/:id/attributes` | `products.write` |
| `POST /products/:id/publish`, `POST /products/:id/archive`, `POST /products/bulk/status` | `products.publish` |
| `DELETE /products/:id`, `POST /products/bulk/delete` | `products.delete` |
| `/categories` (tree, create, edit, move, delete with `force`, attributes) | read: `products.read`, change: `products.write` |
| `/attributes` (definitions, options) | read: `products.read`, change: `products.write` |
| `POST /inventory/adjustments`, `PATCH /inventory/items/:variantId` | `inventory.adjust` |
| `GET /inventory/movements?variantId=` | `inventory.read` |
| `/media/*`, `/products/:id/media` | `products.write` (MEDIA.md) |

Storefront (public, `Cache-Control: public, max-age=60`):

| Route | Gives |
| --- | --- |
| `GET /catalog/products` | cards; `q`, `category`, `priceMin`, `priceMax`, `inStock`, repeated `filter=code:value`, `sort`, `ids`, `page`, `locale` |
| `GET /catalog/products?sort=best_selling` | units sold over the last 30 days, ignoring cancelled, failed-delivery, returning and returned orders; ties newest first |
| `GET /catalog/products?ids=a&ids=b` | up to 24 repeated ids; without `sort` the given order is kept (homepage picked rows) |
| `GET /catalog/products/:slug?locale=` | the product page (any language's slug; `canonicalSlug`, `alternates`, `indexable`) |
| `GET /catalog/categories`, `GET /catalog/categories/:slug` | active tree; one category with breadcrumbs and filters |

Cart (public, its own cookie; changes need `x-csrf-token` = `nv_cart_csrf`):
`GET /cart`, `POST /cart/items`, `PATCH|DELETE /cart/items/:id`,
`POST /cart/claim` (customer token: merges the guest cart into the account
cart). With a customer token every cart route uses the account cart.

## Web

- Back office: `/admin/products` (list, bulk actions), `?product=new` and
  `?product=<id>` (editor: languages, Markdown, media, options and matrix,
  stock dialog, organisation, specifications, publishing),
  `/admin/categories`, `/admin/attributes`.
- Storefront: `/shop`, `/shop/c/[slug]`, `/p/[slug]`, `/cart`; the header
  cart shows the item count. Catalogue pages render on the server from the
  public API (cached a minute); filters live in the address.
