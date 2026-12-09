# Homepage merchandising sections — design

Status: implemented 2026-12-09.

Date: 2026-12-09. Owner approved option 1 (two new section kinds in the
existing homepage system). Builds on the content module
(`2026-12-02-content-module-design.md`) and on campaigns
(`2026-12-08-discounts-design.md` §6.8).

## 1. Intent

Nuvora is a cash-on-delivery store in Algeria. Today its homepage is mostly
fixed information blocks (hero, collections, steps, promises, help) with one
product row (new arrivals). The owner wants it to sell like the large stores
do: the first screens give a reason to buy now (a live offer with its
countdown) and reach a product page in one click; rows of products follow,
by interest (best sellers, on sale, a category, a hand-picked selection).
Reassurance (cash on delivery, delivery to the wilayas) stays lower on the
page, as today.

Success: from the homepage a visitor reaches a product page in one click,
and staff build these rows from the existing homepage admin without code.

## 2. Goals

1. **Campaign spotlight** section: staff choose a live campaign; the section
   shows its banner, title, countdown and products, with a link to
   `/offers/<slug>`. It disappears by itself when the campaign ends, is
   stopped or deleted.
2. **Product row** section: title, number of products, optional "see all"
   link, and a source:
   - `best_sellers`: units sold in the last 30 days;
   - `on_sale`: products in a live campaign or with a compare-at price above
     their price (the shop's `onSale` filter);
   - `category`: products of one category (sub-categories included);
   - `picked`: products chosen by hand, in the chosen order.
3. Rows never look broken: no empty row, no empty slots, no layout shift.
4. Staff place, reorder, schedule and hide these sections exactly like the
   existing kinds (same list, same start/end dates, same active switch).
5. AR (RTL first), FR, EN; light and dark; mobile first.

## 3. Non-goals

- Personalised rows ("for you"), recently viewed and "frequently bought
  together": the related-products project, next in the queue.
- Auto-rotating carousels or sliders (one row scrolls by hand on mobile,
  like new arrivals today).
- A/B tests, click analytics per section.
- Changing existing kinds; `new_arrivals` stays as it is (a product row
  does not get a `newest` source, to avoid two ways to do one thing).
- Sorting the shop page by best sellers in the UI (the API sort added here
  is reused by the shop-page project).

## 4. Anti-goals (failure even if it works)

- A product that is not published, or an ended / stopped campaign, shown on
  the homepage.
- A price on a homepage card different from the product page and the cart
  (cards come from the same public catalogue as the shop, with `sale`).
- Rows fetched in the browser, or a homepage that jumps while rows load.
- A section that breaks the whole homepage when its data is gone (deleted
  category, deleted product, ended campaign): it is skipped, the rest shows.

## 5. Approaches considered

1. **Two new typed kinds in the existing system (chosen).** A zod schema per
   kind in `@nuvora/validation`, one admin form per kind, one storefront
   component per kind, like the eight kinds today. Cheapest, reuses the
   admin list, ordering and scheduling; adding a source later needs code.
2. One generic product grid with free filters: more flexible, but the admin
   form becomes a query builder that is hard to validate and to use.
3. A fully automatic homepage: no staff work, but no control.

## 6. Data and validation

No migration: sections are rows of `HomepageSection` with `kind` and
`config` JSON, as today.

`SECTION_KINDS` gains `campaign_spotlight` and `product_rail` (both may
repeat). Configs (all titles are localized text like the other kinds):

| Kind | Fields |
|------|--------|
| `campaign_spotlight` | `campaignId` (uuid of a `Discount` that is a campaign), `title?` (overrides the campaign title), `count` (4..12, default 8) |
| `product_rail` | `title`, `source` (`best_sellers` / `on_sale` / `category` / `picked`), `categoryId?` (required for `category`), `productIds?` (1..24 uuids, unique, required for `picked`), `count` (4..12, default 8; for `picked` the list length wins), `seeAll` (boolean, default true) |

Rules checked on write (400 with field paths, like other kinds):
`categoryId` only with `category`, `productIds` only with `picked`; the
campaign must be one that can go live, with the same conditions as
`DiscountLookupService` uses for `/offers`: `method = automatic`,
`appliesTo` store / categories / products, a `slug`, an `endsAt`, not
deleted. It may be scheduled, stopped or ended at save time (it simply does
not show until live).

## 7. API

### 7.1 Public catalogue (`GET /catalog/products`)

- New sort `best_selling`: units sold per product over the last 30 days
  (`order_items.quantity`, `orders.created_at` within 30 days), counting
  only orders whose status is not `cancelled`, `failed_delivery`,
  `returning` or `returned` (a parcel refused at the door is not a sale),
  highest first; ties and products with no sales follow by newest.
  `PUBLIC_PRODUCT_SORTS` gains it (the shop UI does not offer it yet).
- New parameter `ids` (repeated, up to 24 uuids): only these products;
  unpublished or unknown ids are dropped silently. With `ids` and no
  `sort`, the given order is kept (`ProductCardsService.byIds` already
  keeps it); today the service defaults `sort` to `newest`, so it must
  tell an absent sort apart when `ids` is present.
- `onSale`, `campaign` and `category` exist already.

All rows therefore come from the same card query (`ProductCardsService`),
with `sale` filled, and the same `Cache-Control`.

### 7.2 Public homepage (`GET /content/home`)

- `ContentModule` imports `DiscountsModule` (for the lookup below and the
  campaign status in §7.3).
- `campaign_spotlight` resolves its campaign with
  `DiscountLookupService.liveCampaignPage` (by id: a `liveCampaignById`
  variant). Not live → the section is left out. Answer: `{ kind, id,
  title (override, else campaign title), campaign: PublicCampaign, count }`.
- `product_rail` answers `{ kind, id, title, source, count, seeAll,
  category: { slug } | null, productIds }`: a category that is no longer
  shown in the shop (inactive or an inactive ancestor, as category tiles
  today) leaves the section out.

### 7.3 Back office

- `GET /content/sections/campaign-options` (permission `content.read`):
  campaigns not deleted, `{ id, name, slug, status, startsAt, endsAt }`,
  newest first — so homepage editors pick a campaign without
  `discounts.read`.
- `GET /content/sections/product-options` (permission `content.read`):
  products a row can pick, `?q=` to search by title or `?ids=` to fetch
  the saved ones in order; pictures are thumbnails.
- Section create / update reuse the existing endpoints and audit actions.

## 8. Storefront (`features/content/storefront`)

- Both kinds render server-side inside the homepage, like `NewArrivals`
  (shared row component: heading with "see all", horizontal snap scroll on
  mobile, 5-column grid from `lg`; `ProductCard` with sale badge).
- Products: `fetchProducts` with `sort` / `onSale` / `category` /
  `campaign` / `ids` and `pageSize = count`.
- **Rows show products that can be bought now**: every row query passes
  `inStock=true`, `picked` included (a sold-out card is not merchandising).
- **Empty rows**: 0 products → the section is not rendered; a spotlight
  whose campaign has 0 such products is not rendered either (no banner
  with nothing to buy). 1–3 products → a grid of that many cards (no empty
  slots, no scroll).
- **Streaming**: as `NewArrivals` today, each row streams behind a skeleton.
  The catalogue reads are cached (`'use cache'`, minutes), so rows are
  normally part of the prerendered page; on a cold cache an empty row may
  collapse after its skeleton. Accepted (same as new arrivals today) rather
  than giving up streaming or counting products in `/content/home`.
- "See all" links: `best_sellers` → `/shop` (until the shop offers that
  sort), `on_sale` → `/shop?onSale=1`, `category` → `/shop/c/<slug>`,
  `picked` → none; spotlight → `/offers/<slug>`.
- **Spotlight layout**: banner (when the campaign has one; else the
  campaign title on the brand band), title, `Countdown` when
  `showCountdown`, then the product row and an "all offers" button. The
  countdown already shows "offer ended" if the cached page outlives the
  campaign.
- Each section has a skeleton of the same height while it streams.
- The pre-opening switch (`STOREFRONT_FEATURES.catalog` off) hides both kinds,
  like the other catalogue kinds.

## 9. Back office (`/admin/content`, homepage tab)

- Kind gallery: two new cards with a schematic preview.
- **Campaign spotlight form**: campaign select (from §7.3, showing status
  and dates; an ended campaign is shown but marked), optional title in
  three languages, count.
- **Product row form**: title (3 languages), source as a choice group;
  category picker (the category tree already used by collection tiles)
  when `category`; product picker with search and reorder (up / down) when
  `picked`; count (hidden for `picked`); "see all" switch.
- Under the form, a line "shows N products now" from the public
  catalogue (same query as the storefront, `inStock` included; the
  category's slug comes from the admin category tree the picker already
  loads), so staff see a row that would be hidden (N = 0) before saving.
- List row label: kind icon + title; status as today.

## 10. Constraints

- Repo conventions: no magic numbers, no loops/switch in new code
  (lookup maps; the two existing switches over kinds —
  `PublicHomeService.resolve` and `imagePublicIds` — simply gain cases,
  they are not refactored), explicit return types, every regex with an example
  comment, one commit per task, tests with each task.
- Money and sale data only from the public catalogue; no price computed in
  the web app.
- RTL first; light and dark; WCAG AA contrast; hit areas ≥ 44 px.

## 11. Tests

- Validation: each config schema (valid / invalid source-field pairs,
  bounds, unique ids).
- API e2e: `best_selling` order (cancelled orders and orders older than 30
  days ignored; ties by newest); `ids` keeps order and drops unpublished;
  spotlight left out when the campaign is scheduled, ended, stopped or
  deleted; rail left out for a hidden category; `campaign-options`
  permission.
- Web unit: row layout choice (0 / 1–3 / ≥4), "see all" href per source,
  form problems per source.
- Browser: both kinds in AR/FR, light/dark, mobile; a spotlight whose
  campaign ended.

## 12. Calls made by the designer (correctable)

- 30 days for best sellers; units, not revenue.
- Count 4..12, default 8, as new arrivals.
- 1–3 products still show (as a grid); only an empty row is hidden, and a
  spotlight with no product is hidden.
- Best sellers ignore cancelled, failed-delivery, returning and returned
  orders.
- Rows show in-stock products only, hand-picked rows included.
- A row that turns out empty on a cold cache may collapse after its
  skeleton (as new arrivals today).
- `picked` keeps hand order and ignores `count`.
- Campaign picker through a content endpoint, so content editors need no
  discounts permission.
- No `newest` source in product rows (new arrivals already covers it).

## 13. Left to the builder

- Exact visual of the spotlight (follow the banner kind's tones and the
  offers page header), schematic previews in the gallery, skeleton shapes.
- Where the "shows N products now" line fetches from (public catalogue
  through the web's server action or a client fetch with the same query).
