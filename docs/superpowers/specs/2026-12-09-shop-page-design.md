# Shop page (filters with counts) — design

Date: 2026-12-09. Owner approved the behaviour proposal and option 1
(counts computed in PostgreSQL by our API). Builds on the public catalogue
(`apps/api/src/modules/catalog-public`), the shop pages
(`/shop`, `/shop/c/[slug]`, `features/shop`) and campaigns
(`2026-12-08-discounts-design.md`).

## 1. Intent

Nuvora is a cash-on-delivery store in Algeria, mostly browsed on phones.
The shop page today has search, three sorts, a min/max price, "in stock",
"on sale", attribute filters (category pages only) and previous/next
pages, but no counts, no chips, no phone sheet, and its price filter and
price sorts ignore campaign prices. The owner wants it to work like the
large stores: a visitor narrows a few hundred products to the few that
fit, sees at every step how many remain, and never meets a price that
disagrees with the card.

Success: on a phone, a visitor picks a category, a size and a price
ceiling in under a minute, each option tells them how many products it
leaves, and every price filter or sort agrees with the price on the card.

## 2. Goals

1. **Counts on every option** (category, attribute options, variant
   options such as size and colour, in stock, on sale): the number of
   products the option would leave given the *other* groups' choices
   (Amazon style). An option that would leave 0 is shown greyed out and
   disabled, unless it is already chosen.
2. **Chosen filters as chips** above the results, each removable, plus
   "Clear all".
3. **Campaign price everywhere**: price filter, price sorts and the price
   range use the price the customer pays (the same rule as `saleOf`: the
   best live campaign on the cheapest variant).
4. **Sorts**: best sellers (default), newest, price low→high, price
   high→low.
5. **Attribute and variant-option filters on `/shop` too**, not only on
   category pages.
6. **Numbered pages**: first, previous, a window of pages, next, last;
   24 products per page (today's default); every state in the address
   (shareable, rendered on the server, indexable rules unchanged).
7. **Price range**: two fields with the real lowest and highest payable
   price of the current results as placeholders.
8. **Phone**: a "Filters (n)" button and a sort button above the results;
   filters open in a bottom sheet whose main button reads "Show N
   products" (live count); chips scroll horizontally under the buttons.
9. AR (RTL first), FR, EN; light and dark; WCAG AA; hit areas ≥ 44 px.

## 3. Non-goals

- Infinite scroll, "load more".
- Rating filters (reviews come later), brand pages, search inside a
  filter group, typo-tolerant search (option 2, a search engine, is
  deferred until search becomes a problem).
- Saved searches, filter analytics.
- Changing the product card or product page.

## 4. Anti-goals (failure even if it works)

- A price filter or sort that disagrees with the price on the card.
- A count that differs from the number of products the option actually
  shows.
- Counts fetched in the browser, or a page that jumps while they load.
- A filter that leads to an empty page with no way back (every empty
  state offers "Clear all").

## 5. Approaches considered

1. **Counts in PostgreSQL through our API (chosen).** A facets query next
   to the existing card query, same filters, cached for minutes. Nothing
   new to run; plain text search stays.
2. A search engine (Meilisearch / Typesense): counts and typo tolerance
   built in, but a new service to run and keep in sync with prices and
   campaigns that change by the minute. Deferred.
3. Counts in the browser from the whole catalogue: breaks as the store
   grows. Ruled out.

## 6. Data

No migration. Facets come from existing tables:

- **Categories**: active categories with active ancestors, via
  `product_categories`; a product counts under its categories and their
  ancestors.
- **Attributes**: `attribute_definitions` with `filterable` and
  `is_active`, through `product_attribute_values` (options, booleans) —
  as `attributeCondition` does today.
- **Variant options** (size, colour…): `product_options.name` is the
  technical key ("Size", "Color"), `product_option_values.value` the
  value ("M", "Black"), with localized labels and `swatch_hex`. Names and
  values are compared trimmed and case-insensitively ("Size" = "size").
  **All chosen option values must sit on one variant**: `Size=M` +
  `Color=Black` matches a product only if one active, non-deleted variant
  is both M and Black (that is what the customer can order); with
  `inStock`, that variant must also be available. Several values inside
  one group are OR'ed (M or L). A group's label and each value's label
  and swatch come from the most common localized text among the matching
  products (ties: the earliest-created product). A variant-option group
  appears only when at least 2 products of the group's own base set
  (every filter except that group) carry its name.
- **Visibility**: products without a usable translation in the visitor's
  language chain are excluded in SQL for the list total and for every
  count (today the card builder drops them after counting).

## 7. API

### 7.1 Payable price in SQL

The card query gains a `pay_min` per product: the price on the card —
the cheapest variant's price after the best live campaign for that
variant (percentage or fixed, floored at 0, same rounding as
`campaignUnitPrice` and `bestCampaign`), i.e. exactly `saleOf(...).price`
or the variant price when there is no sale. Live campaigns are already
loaded by the service; their rules are passed into SQL as parameters.
`priceMin` / `priceMax` filter on `pay_min` (the card's "from" price:
`pay_min >= priceMin AND pay_min <= priceMax`, replacing today's range
overlap), and both price sorts use `pay_min`, so the filter and the sort
always agree with the card. A parity test checks that, for a set
of campaigns and variants, the SQL payable minimum equals `saleOf(...).price`
(or the variant price when no sale).

### 7.2 `GET /catalog/facets`

Same filter parameters as `GET /catalog/products` (its own DTO without
`sort`, `page`, `pageSize`, `ids`), including `category` and `campaign`. Answer (`PublicFacets` in
`@nuvora/contracts`):

```
{
  total: number,                                   // products matching all filters
  price: { min: string, max: string } | null,      // payable, all filters except price
  categories: { slug, name, count }[],              // children of the current category (or roots on /shop)
  attributes: { code, label, kind, unit, options: { code, label, count }[] }[],
  variantOptions: { name, label, values: { value, label, swatchHex, count }[] }[],
  inStock: number, onSale: number
}
```

Each group's counts apply every filter except that group's own (so
choosing `M` keeps `L` countable); within a group, values are OR'ed, groups
are AND'ed (as attribute filters are today). Groups with no option above 0
and nothing chosen are left out. On a category page the attribute groups
are the attributes linked to the category's lineage (as today); on
`/shop` and offer pages, every active filterable attribute of kind option
or boolean (number and text kinds are not faceted). Same `Cache-Control` as the product list.

### 7.3 Variant-option filter on the product list

`GET /catalog/products` and `/catalog/facets` accept repeated
`option=<name>:<value>` (name and value URL-encoded; validated length).
`best_selling` becomes the shop's default sort.

## 8. Storefront

- `ShopParams` gains `options: string[]`; the default sort becomes
  `best_selling` (the homepage project made `/shop?sort=best_selling`
  fall back; that is reversed now that the shop offers it).
- Pages with facets: `/shop`, `/shop/c/[slug]` and `/offers/[slug]`
  (scoped by `campaign`) — all three use `ShopView`.
- The page fetches products and facets inside one cached function (one
  cache entry per address, so a count never comes from a different
  minute than the list); the filter panel renders from facets (no client
  fetch). The phone sheet's "Show N" uses the same cached facets fetch
  for the staged address.
- **Categories** stay navigation: choosing a category goes to
  `/shop/c/<slug>` and carries the other filters in the query string;
  the category shows in the breadcrumb, not as a chip. Category counts
  use every other filter.
- Both copies of the default sort (`shop-params.ts` and
  `shop-filters.tsx`) move to `best_selling`.
- **Desktop**: the side panel (categories, price, attribute and option
  groups, in stock, on sale) with counts; chips and "Clear all" above the
  grid; result count and sort on one line.
- **Phone** (< `lg`): "Filters (n)" and sort buttons; a bottom sheet
  (existing Sheet component) holding the same panel; choices inside the
  sheet are staged and applied with "Show N products", where N comes from
  a facets request made for the staged choice (server action, debounced);
  "Clear" inside the sheet.
- Swatch options show their colour dot with the label; labels never rely
  on colour alone.
- Pagination: first/prev/pages/next/last with a window of 5, `rel`
  prev/next kept, `aria-current="page"`.

## 9. Constraints

- Repo conventions: no magic numbers, no loops/switch in new code,
  explicit return types, regex example comments, one commit per task,
  tests with each task.
- Prices and counts only from the API; no price computed in the web app.
- Facets query must stay fast for a few thousand products: one SQL round
  trip per group at most, run in parallel; cached for minutes.
- RTL first; light and dark; WCAG AA; hit areas ≥ 44 px.

## 10. Tests

- API unit: payable-price parity with `saleOf` (percentage, fixed,
  floored, overlapping campaigns, compare-at).
- API e2e: price filter and price sorts by campaign price; facets counts
  per group with the group's own filter excluded; AND across groups, OR
  inside; variant-option filter; a group hidden with < 2 products;
  `inStock` / `onSale` counts.
- Web unit: params round-trip with options; chips from params; pagination
  window; staged sheet choices to address.
- Browser: AR/FR, light/dark, phone sheet, a campaign product filtered by
  its sale price.

## 11. Calls made by the designer (correctable)

- Best sellers is the default sort.
- Options that would leave 0 are greyed out, not hidden.
- Variant-option groups need at least 2 products sharing the name.
- The phone sheet stages choices and applies them with "Show N
  products"; desktop applies each click at once.
- 24 per page; a window of 5 page numbers.
- One variant must carry all chosen option values (and be in stock with
  `inStock`).
- Price filter and both price sorts use the card's "from" price
  (`pay_min`); the old range-overlap rule goes.
- Variant options matched case-insensitively; labels from the most
  common text.
- Offer pages get facets too; categories stay navigation, not chips.
- Products and facets share one cache entry per address.
- Best sellers as default even though the order shifts as sales come in
  (newest breaks ties; pages may reshuffle between visits, as on large
  stores).

## 12. Left to the builder

- Exact SQL shape for facets (CTE reuse vs one query per group), as long
  as counts match the product list exactly.
- Visual details of chips, sheet and swatches (follow existing shop and
  admin components).
