# Frontend (apps/web)

Next.js 16 App Router (Cache Components on), React 19, TypeScript strict,
Tailwind v4, shadcn/ui on Base UI, TanStack Query + Table, React Hook Form +
Zod, Sonner, Motion. One app, two experiences: the storefront and the back office.

## Layout

```
src/
  app/[lang]/                 every page is under a locale segment (ar | fr | en)
    (store)/                  storefront: home, shop, product, cart, checkout (+ placed),
                              orders/[number] (guest), track-order, account (orders,
                              addresses, security), about, contact, faq, privacy,
                              terms, delivery-returns
    (auth)/                   staff sign-in, forgot / reset password
    admin/                    back office: overview, users, roles, account, products,
                              categories, attributes, customer-accounts, orders,
                              returns, call-queue, risk, settings/shipping,
                              settings/confirmation, modules, modules/[module]
  proxy.ts                    locale redirect, optimistic admin gate, ad attribution
                              touches (first touch once, last touch each visit)
  config/capabilities.ts      what the API implements today (the one switch)
  config/site.ts              public config (API URL, site URL, support channels)
  i18n/                       locales, dictionaries (en is the type source), Intl formatting
  services/api/               fetch transport + ApiError (status, code, violations)
  features/<area>/            api.ts (typed endpoints), components, hooks, rules
  components/ui/              shadcn components (generated; edit through the CLI)
```

## Design system

The UI follows the Nuvora design system
(https://claude.ai/artifact/EnW7yQS4X4NRZ7Qz6yG1uD). Values are copied, not approximated.

| Concern | Where |
| --- | --- |
| Colour tokens, light and dark | `src/app/globals.css` (`--surface`, `--ink`, `--primary`, `--dawn`, …); shadcn's names (`--background`, `--card`, `--muted`, …) are aliases onto them |
| Theme | `next-themes`, class on `<html>`; light, dark or the device's setting (`components/theme`) |
| Type | Bricolage Grotesque (display), Instrument Sans (text), JetBrains Mono (code); `type-display-xl` … `type-label` utilities. IBM Plex Sans Arabic is the Arabic fallback in every stack: the system's faces have no Arabic glyphs |
| Logo | `components/brand/logo.tsx`, a port of the system's Logo component (same geometry). `ThemedLogo` picks the colour or reversed tone by theme; brand grounds (spruce footer, login panel) always use `reversed` |
| Logo files | `public/brand/*.svg` (from the Logos asset group); favicon `src/app/icon.svg`; `apple-icon.png` and `opengraph-image.png` exported from the app icon and social banner SVGs |
| Components | shadcn components restyled to the system's specs: buttons 32/40/48px with label type, 40px inputs on `surface-raised`, 6px badges; `StatusBadge` and `SparkBadge` for status and "new" |

Rules kept from the system: `primary` is the only action and selection colour; dawn
appears only in the logo, the "new"/"opening soon" badge and marketing art; the brand
colours are used for marketing grounds, never for UI chrome; the name is written
"Nuvora" in text, never in capitals.

## Localization

- `/` redirects to the remembered language (`nv_locale` cookie), then
  `Accept-Language`, then Arabic.
- `<html lang dir>` comes from the locale: `ar-DZ`/`rtl`, `fr-DZ`/`ltr`, `en-GB`/`ltr`.
  Layout uses logical properties (`ms-`, `pe-`, `start-`), so RTL needs no mirrored CSS.
  Emails, phones, IPs and codes are wrapped in `dir="ltr"`.
- `fr.ts` and `ar.ts` are checked against `en.ts` with `satisfies Dictionary`:
  a missing key is a compile error. A test rejects invisible bidi control characters.
- Prices: `formatPrice` (Intl, DZD, no centimes) → `2 500 DA`, `‏2.500 د.ج.‏`.

## Back-office auth

Implements the frontend requirements of [AUTH.md](AUTH.md):

| Concern | Implementation |
| --- | --- |
| Access token | memory only (`features/auth/session/session-store.ts`); never in storage or readable cookies |
| Restore on reload | `POST /auth/refresh` with the HttpOnly cookie + `x-csrf-token` from `nv_csrf` |
| Refresh serialization | one in-flight promise per tab + Web Locks across tabs (`serialize.ts`), required by reuse detection |
| Expired token | one refresh and replay on 401; failure ends the session and returns to sign-in with `?next=` |
| Sign-out | `POST /auth/logout`; local session cleared whatever the outcome; query cache dropped |
| Route protection | proxy redirects when no CSRF cookie exists (UX only); `AuthGate` re-checks; the API enforces |
| Permissions | `hasPermission` / `<RequirePermission>` / `<Can>` hide what the user cannot do; `features/users/access.ts` mirrors the privilege rules (owner, self, role dominance) only to avoid offering refused actions |

Cookies are shared by host, not port, so `localhost:3000` reads the API's
`nv_csrf` cookie in development. On separate subdomains in production, set
`AUTH_COOKIE_DOMAIN` on the API (see AUTH.md).

## Integration map

| Screen | Endpoints | Status |
| --- | --- | --- |
| Login | `POST /auth/login` | connected |
| Session restore / sign-out | `POST /auth/refresh`, `POST /auth/logout` | connected |
| Overview | `GET /users` (count), `GET /roles`, `GET /sessions`, `GET /health` | connected, each card gated by permission |
| Dashboard (on the overview) | `GET /analytics/overview`, `GET /analytics/attention` | connected for `reports.read` (REPORTS.md) |
| Reports | `GET /reports/*`, `GET /reports/attribution`, CSV | connected |
| Customers | `/customers`, `/customers/:id`, `/customers/:id/orders`, `POST /customers/:id/notes` | connected; customer accounts link to the customer page |
| Users | `GET/POST /users`, `PATCH /users/:id`, `/status`, `/role`, `/password`, `DELETE /users/:id/sessions`, `DELETE /users/:id` | connected: server pagination, search, role and status filters (in the URL) |
| Roles | `GET /roles`, `GET /permissions`, `PATCH /roles/:id/permissions` | connected: grant/revoke diff, read-only where the API would refuse |
| My account | `GET /auth/me`, `PATCH /auth/change-password`, `GET/DELETE /sessions`, `POST /auth/logout-all` | connected |
| Modules | none | static status of every planned module (`config/capabilities.ts`) |
| Storefront content pages | none needed | static, prerendered per locale |
| Shop, search, product, cart | `/catalog/*`, `/cart` | connected (CATALOG.md); sale badges, "On sale" filter |
| Homepage sections (storefront) | `GET /content/home`, `GET /catalog/products?sort=best_selling`, `?ids=` | connected: `campaign_spotlight` (only while its campaign is live) and `product_rail` (best sellers, on sale, category, picked); rows show in-stock products only; 0 hidden, 1-3 grid, 4+ row; see "Homepage merchandising" below |
| Homepage sections (back office) | `/content/sections`, `GET content/sections/campaign-options`, `GET content/sections/product-options?q=|ids=` | connected: spotlight and rail forms, product picker, live preview count (`content.read` for the options, writes as before) |
| Offers | `GET /catalog/campaigns/:slug`, `/catalog/products?campaign=` | connected: `/offers/<slug>` (DISCOUNTS.md) |
| Discounts (back office) | `/discounts/*` | connected: discounts and campaigns tabs (DISCOUNTS.md) |
| Checkout | `/checkout/delivery-options`, `/checkout/quote`, `POST /checkout/orders` | connected: cash on delivery, quote token, `Idempotency-Key`, discount code, sends attribution touches and consent (if answered) |
| Order page, tracking | `GET /order-access/:number`, `POST /track`, phone code endpoints | connected |
| Account orders | `/customer/me/orders`, `/customer/me/orders/:number` | connected |
| Orders (back office) | `/orders`, `/orders/:id`, transitions, edit, notes, export | connected; "Record a return" instead of "mark returned" |
| Returns | `/returns`, `POST /orders/:id/returns`, receive / inspect / approve | connected (approval needs `inventory.adjust`) |
| Call queue | `/orders/confirmation-queue/next`, `/orders/:id/confirmation-queue/release`, `/orders/:id/calls`, `/orders/:id/notes` | connected |
| Risk | `/risk/*` | connected |
| Settings → Shipping providers, Confirmation | `/shipping/*`, `/settings/*` | connected |

## Homepage merchandising

Two homepage section kinds sit beside the fixed blocks (spec:
`docs/superpowers/specs/2026-12-09-homepage-merchandising-design.md`).

- `campaign_spotlight`: a campaign banner with countdown. The API resolves it
  only while the campaign is live; saving checks the campaign is choosable
  (automatic, store/categories/products scope, has a slug and an end date, not
  deleted). Stopped or ended campaigns drop out of `/content/home` within the
  cache life.
- `product_rail`: source `best_sellers`, `on_sale`, `category` or `picked`.
  A rail whose category is hidden is left out. The storefront shows in-stock
  products only: none hides the row, 1-3 render as a grid, 4 or more as a
  scrolling row (`features/content/storefront/merchandising.ts`).
- Back office forms: `campaign-spotlight-form`, `product-rail-form`,
  `product-picker`, and a preview count (server action, zod-validated).

## Shop page

`/shop`, `/shop/c/[slug]` and `/offers/[slug]` (scoped by `campaign`) render
`ShopView` on the server from the address (spec:
`docs/superpowers/specs/2026-12-09-shop-page-design.md`).

- Address: `ShopParams` (`features/shop/shop-params.ts`): `q`, `sort`
  (default `best_selling`, left out of the URL), price range, `inStock`,
  `onSale`, `page`, repeated `filter` and `option`. Malformed values are
  dropped.
- One cached fetch per address: `fetchShopListing` reads products and
  `/catalog/facets` together (`'use cache'`, minutes), so the grid and its
  counts never come from different minutes. The panel needs no client fetch.
- Desktop (`lg` and up): `FacetPanel` side card with counts (categories stay
  links carrying the other filters; zero-count choices greyed), chips with
  "Clear all" above the grid, result count and sort on one line, numbered
  pages (window of 5, first and last).
- Phone (below `lg`): the side card is hidden; the search box sits above the
  result line, which holds "Filters (n)" and the sort. The button opens
  `FilterSheet` (bottom sheet) with `FacetPanel` in staged mode (`onChange`):
  choices stay local until "Show N products"; closing drops them. N comes from
  `stagedCountAction` (server action: zod-checked, then re-read through
  `parseShopParams`), debounced 300 ms, and reads the same cached listing the
  page will use. Group counts in the sheet stay the current page's.

## Gaps

Nothing below is simulated in the UI.

API exists, screen missing:

1. **Manual shipments**: recording a parcel given to a carrier by hand and
   its statuses (`POST /orders/:id/shipments/manual`, `POST /shipments/:id/status`),
   and requesting API shipments, labels and cancellation from the order page.
2. **Wilaya names in reports** come from the order snapshot
   (`orders.wilaya_name`), so the Arabic dashboard can show "Alger".

Not in the API yet (tables and reserved permissions only):
payments / COD payouts (task F2, waits for a carrier statement sample),
marketing, reviews, notifications admin, the audit log.

Storefront: no cookie-consent banner yet. Checkout sends ads consent only
from the `nv_consent` cookie ({"ads": true|false}) that such a banner would
set; without it no ad-pixel id (`_fbp`, `_fbc`, `_ttp`) is ever sent or stored.

## Turning a module on

1. Ship its NestJS controller and contracts in `@nuvora/contracts`.
2. Add `features/<module>/api.ts` against those contracts, then the screen.
3. Replace `app/[lang]/admin/modules/[module]` for that key with the real
   route, move the key from `PLANNED_ADMIN_MODULES` to the live navigation, or
   flip the `STOREFRONT_FEATURES` flag and replace the `UnavailableScreen`.

## Commands

```bash
pnpm --filter @nuvora/web dev          # http://localhost:3000 (API on :3001)
pnpm --filter @nuvora/web test         # unit tests (Vitest)
pnpm --filter @nuvora/web lint
pnpm --filter @nuvora/web check-types  # run `next typegen` first on a fresh clone
pnpm --filter @nuvora/web build
```
