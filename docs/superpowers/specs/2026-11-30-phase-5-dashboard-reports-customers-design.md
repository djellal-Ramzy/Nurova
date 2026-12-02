# Phase 5 — Dashboard, reports and customers (design)

Status: draft for approval (2026-11-30).

## 1. Intent

NUVORA sells by cash on delivery in Algeria. A large share of placed orders
never becomes money: cancelled at the confirmation call, refused at the door,
returned. The owner needs to open the back office and see **the money that
actually arrived and where the rest leaks**, act on what is waiting, and know
their customers, most of whom are guests known only by phone number.

The owner asked for a beautiful, professional dashboard with professional
motion, designed with the `frontend-design` and `ui-ux-pro-max` skills, and
delegated the product and technical decisions ("as an e-commerce expert and
senior developer, start with your vision"). The direction below (the "cash
band") was shown as a mockup and approved.

## 2. Goals

1. **Dashboard** (`/admin`): delivered money for a period, the COD pipeline
   with its leaks, key rates with the change against the previous period,
   a daily trend, what needs attention now, top products, wilayas ranked by
   delivery rate, top campaigns.
2. **Reports** (`/admin/reports`): sales, products, wilayas, campaigns,
   confirmation team, carriers; each a table with a small chart and a CSV
   export.
3. **Customers** (`/admin/customers`): every customer (guest or with an
   account), searchable by name or phone in any format, filterable by
   segment and wilaya; a customer page with their numbers, order history,
   staff notes and risk actions.

## 3. Non-goals

- Ad spend entry, ROAS and cost per delivered order (the `ad_spend` table
  exists; entering spend is a later task).
- A map of Algeria (the topology that is easy to reach has the old 48
  wilayas, not the 58; a ranked list tells the same story reliably).
- Exporting customer lists or any personal data as files.
- Editing customer identity data, merging customers, erasure requests.
- Scheduled e-mailed reports, real-time streaming, a data warehouse.

## 4. Anti-goals (failure even if it works)

- Counting placed orders as sales. Every money figure is delivered money
  unless its label says otherwise.
- Rates deflated by orders still in progress (a 2-day-old order is not a
  failed delivery).
- A slow dashboard: over ~1 s to the numbers on a normal store, or motion that
  delays reading them.
- Profit or cost figures visible to staff without `reports.financial`;
  customer phones to staff without `customers.read`.
- A design that looks like a generic admin template, or that breaks the
  NUVORA design system (values are copied, not approximated: FRONTEND.md).

## 5. Constraints

- Existing stack: NestJS API, Prisma / PostgreSQL, Next.js 16 web, Recharts
  (already a dependency), the `motion` library (already a dependency),
  shadcn/ui on Base UI, TanStack Query and Table.
- NUVORA design system: Spruce `#131921`, Aurora `#232f3e`, Dawn `#ff9900`,
  Bone `#ffffff`; Sora (display and numbers), Manrope (Latin text), Cairo
  (Arabic); light and dark themes; AR (default, RTL) / FR / EN.
- Phase 4 rules hold: no configurable value in code (SettingsService), money
  as decimal strings, every staff change audited, permissions checked by the
  API.
- Store time zone: Africa/Algiers (UTC+1, no daylight saving). Days, weeks and
  "today" are Algiers days. One constant in `@nuvora/contracts`
  (`STORE_TIME_ZONE`), shared by API and web (my call: a single-country store;
  making it a setting adds nothing today).

## 6. Approaches considered (how the numbers are computed)

| Approach | Trade-off |
| --- | --- |
| **A. Live SQL aggregates per request** (chosen) | Always exact and fresh, no jobs, no staleness. Fine for tens to hundreds of thousands of orders with the right indexes. Cost grows with history scanned, bounded by the period filter. |
| B. Daily roll-up table filled by a job | Fast at any size; but numbers lag, every definition lives twice (job and query), and late events (a refusal 10 days later) need re-computation. |
| C. PostgreSQL materialized views refreshed on a schedule | Simple reads; refresh locks and staleness, awkward per-period comparisons. |

Chosen: **A**, with indexes added for the date columns the queries filter on,
and the API shaped so a roll-up can replace the SQL later without changing
contracts. Performance budget: the overview endpoint answers in under 300 ms
for a 30-day period on a store with 100 000 orders (checked with seeded data
and `EXPLAIN` in the plan).

## 7. Definitions (the numbers mean exactly this)

Two views, never mixed in one figure:

- **Cash view** (money that arrived in the period): orders whose
  `delivered_at` falls in the period. "Delivered money" = sum of their
  `total` (what the carrier collected, shipping fee included).
- **Cohort view** (what happened to orders placed in the period): orders whose
  `created_at` falls in the period, followed to their current state.

| Figure | Definition |
| --- | --- |
| Delivered money | Cash view: Σ `orders.total` delivered in the period. |
| Delivered orders | Cash view: count. |
| Average delivered order | Delivered money ÷ delivered orders. |
| Placed | Cohort: orders created in the period. |
| Confirmed | Cohort: `confirmed_at` set. |
| Cancelled at confirmation | Cohort: cancelled with no `confirmed_at`. |
| Awaiting confirmation | Cohort: still `awaiting_confirmation`. |
| Shipped | Cohort: `shipped_at` set. |
| Delivered (cohort) | Cohort: `delivered_at` set. |
| Refused / returned | Cohort: reached `returning` or `returned` without delivery. |
| In transit | Cohort: shipped, not delivered, not returning / returned. |
| **Confirmation rate** | confirmed ÷ (confirmed + cancelled at confirmation). Orders still awaiting are excluded and shown apart. |
| **Delivery rate** | delivered ÷ (delivered + refused / returned), among shipped orders that reached an end. In transit excluded and shown apart. |
| Return rate (product) | units returned ÷ units delivered, for the product. |
| **Estimated profit** (`reports.financial` only) | Cash view: delivered money − Σ(`order_items.unit_cost` × quantity) of those orders − Σ `shipments.carrier_cost` of shipments that ended (delivered or returned) in the period − Σ `returns.return_cost` of returns received in the period (the carrier keeps its fee from the COD it pays out, so it is a cost even though the customer paid a shipping fee). When some delivered units have no cost, the figure is marked incomplete with the share missing; it is never presented as exact. |
| Change vs previous | The same figure over the previous period of equal length; shown as % for amounts and counts, as points for rates. |

Every staff screen states which view a figure belongs to in its help text
("delivered between …", "of orders placed between …").

## 8. Experience

### 8.1 Dashboard (`/admin`)

Shown to staff with `reports.read`. Staff without it keep today's overview
(team, sessions, catalogue cards); those cards move below the dashboard for
everyone who has both.

**Period picker**: Today, 7 days, 30 days (default), this month, custom range;
kept in the URL (`?period=30d`, or `?from=YYYY-MM-DD&to=YYYY-MM-DD`), so a view
can be shared and survives reload.

**The cash band** (the one bold element): a full-width Spruce panel.

- The headline: delivered money for the period in Sora, large, Dawn; the
  change against the previous period; the estimated profit next to it for
  `reports.financial` (with "incomplete" when costs are missing).
- The COD pipeline: placed → confirmed → shipped → delivered as one row of
  four stages, each with its count and conversion from the previous stage,
  a bar whose length is proportional to the placed count; the leaks hang
  under the stage they leave from, in red: cancelled at the call (under
  confirmed), refused / returned (under delivered). Still awaiting and in
  transit appear as muted counts, not as losses.
- Dawn is used only for delivered money and the delivered stage. Nothing
  else on the page is Dawn, so the colour keeps its meaning.

**Below the band**, quiet and dense on white (cards with the standard radius,
no decorative shadows):

1. **Needs attention now**: awaiting confirmation (not locked), callbacks
   due, held for review, shipments with an unknown outcome, returns waiting
   for inspection or approval, low-stock variants. Each a count and a link to
   the screen that handles it; an item appears only if the viewer may open
   that screen.
2. **Delivered money per day**: an area chart (one series), Algiers days,
   tooltip with the day's delivered money and delivered orders.
3. **Top products**: by delivered units, with delivered money and return rate.
4. **Wilayas by delivery rate**: placed and delivery rate per wilaya, sorted
   worst first among wilayas with at least a minimum number of finished
   shipments (setting `reports.minShipmentsForRate`, default 10, so one refusal
   in a small wilaya is not shown as "0 %"); rates under the store's average
   by more than 10 points in red.
5. **Top campaigns**: last-touch source / campaign with orders, delivery rate
   and delivered money (from the attribution report).

Empty store or empty period: each section shows what will appear and why it
is empty ("No order was delivered in this period"), never zeros dressed as
data.

### 8.2 Motion

One orchestrated moment, when the dashboard first loads (or the period
changes):

- the delivered-money figure counts up from 0 (900 ms, ease-out cubic) on
  first load; on a period change it tweens from the old value to the new one
  (400 ms);
- the pipeline bars grow in reading direction (right to left in Arabic), one
  stage after another (700 ms each, 100 ms apart);
- the trend's line and area draw in once (Recharts animation, 1 s), after the
  band.

Nothing else moves on its own. Motion that answers the user: tooltips, hover
states (colour or 1 px lift at most), tab and filter changes cross-fade
(150–200 ms). With `prefers-reduced-motion`, everything renders at its final
state instantly. Implemented with `motion` (already used by the storefront)
and Recharts' own animation; no GSAP.

### 8.3 Reports (`/admin/reports`)

Same period picker; one tab per report (in the URL); each tab is a table
(TanStack Table, sortable) with one small chart above it and **Export CSV**
(UTF-8 with BOM for Excel, Arabic names readable).

| Tab | Rows | Columns | Chart |
| --- | --- | --- | --- |
| Sales | Algiers days | placed, confirmed, delivered (cash), delivered money, refused / returned | delivered money per day |
| Products | variants | placed units, delivered units, delivered money, return rate | top 10 by delivered money |
| Wilayas | wilayas | placed, confirmation rate, delivery rate, delivered money, average delivery days | delivery rate ranked |
| Campaigns | source / medium / campaign | orders, confirmed, delivered, returned, delivered money (existing `GET /reports/attribution`) | delivered money by source |
| Confirmation team | staff members | calls, confirmed, cancelled, no answer, confirmation rate, average attempts per confirmed order | confirmation rate per member |
| Carriers | delivery providers | shipped, delivered, refused / returned, delivery rate, average days from handover to delivery | delivery rate per carrier |

Profit columns (product margin) appear only with `reports.financial`.

### 8.4 Customers (`/admin/customers`)

**List** (`customers.read`): search by name or phone (any Algerian format:
`0555…`, `+213 555…`, `555…`); filters: segment, wilaya; sort by last order,
delivered money, orders. Columns: name, phone, wilaya of the last order,
orders, delivered, refused, delivered money, last order, risk badge, account
badge when they have an account. Server-side pagination.

**Segments** (computed, not stored):

| Segment | Rule |
| --- | --- |
| New | exactly one order |
| Returning | two or more delivered orders |
| VIP | at least `customers.vipMinDeliveredOrders` delivered orders (setting, default 3) |
| At risk | risk level high, or blocked by staff, or on the watchlist |
| Never delivered | two or more orders and none delivered |

**Customer page**: name, phone (click to call on mobile), account link if
any, first and last order; numbers (orders, delivered, refused, cancelled,
delivered money, delivery rate); order history (links to the order page);
staff notes (add a note: `customers.write`, audited); risk: level and reasons,
and the existing watchlist / trusted / blocked actions for staff with
`customers.manage_risk` (reusing the risk module's endpoints).

## 9. API

New module `analytics` (read-only, `reports.read`):

- `GET /analytics/overview?from&to` → cash figures, pipeline, rates, previous
  period, daily series, top products, wilayas, top campaigns; profit only when
  the caller has `reports.financial`.
- `GET /analytics/attention` → counts for "needs attention", each included
  only when the caller holds that screen's permission (orders.confirm,
  orders.read, shipping.read, inventory.read).
- `GET /reports/sales|products|wilayas|confirmation|carriers?from&to[&format=csv]`
  (the existing `/reports/attribution` gains `format=csv`).

Periods: `from` / `to` are Algiers calendar dates, inclusive; at most 366 days;
default the last 30 days. Every query filters on an indexed date column first.

New module `customers-admin`:

- `GET /customers?q&segment&wilayaId&sort&page` (`customers.read`).
- `GET /customers/:id` (`customers.read`): profile, numbers, risk, notes,
  account link; `GET /customers/:id/orders?page`.
- `POST /customers/:id/notes` (`customers.write`, audited `customer.note_added`).

Contracts in `@nuvora/contracts` (`analytics.ts`, `customers-admin.ts`).
Settings added: `reports.minShipmentsForRate` (default 10),
`customers.vipMinDeliveredOrders` (default 3).

Migration (additive): partial indexes on `orders(delivered_at)`,
`orders(confirmed_at)`, `orders(shipped_at)` where not null; a trigram or
prefix index for customer name search if the plan's measurements need it.

## 10. Web

- Charts: the shadcn `chart` component (Recharts wrapper) added through the
  shadcn CLI, so chart colours and tooltips follow the design tokens in both
  themes; RTL handled by reversing the category axis and mirroring tooltips.
- Numbers: Sora, tabular figures; amounts with `Intl.NumberFormat` per locale
  and "دج / DA / DZD".
- Navigation: Reports (`reports.read`) and Customers (`customers.read`) become
  live items; both leave `PLANNED_ADMIN_MODULES`. The customer-accounts screen
  stays (account administration) and links to the customer page.
- Loading: skeletons shaped like the final layout (no layout shift); errors
  with a retry; React Query with a 60 s stale time.
- Accessibility: every chart has a text summary and the table view; colour is
  never the only signal (red rates also carry a "below average" label);
  keyboard-reachable period picker and tabs; contrast 4.5:1 on the dark band.

## 11. Testing

- API e2e: cash vs cohort definitions; rates exclude in-progress orders;
  Algiers day boundaries (23:30 UTC belongs to the next Algiers day); previous
  period; profit hidden without `reports.financial` and marked incomplete
  without costs; attention counts per permission; each report's numbers on a
  known fixture; CSV shape; customer search by phone formats; segments; notes
  audited; permissions refused.
- Performance: a separate script (not part of the regular e2e run, which must
  stay fast) seeds 100 000 orders into a throw-away `_test` database, times the
  overview and report endpoints against the budget, and prints the query
  plans; results recorded in the plan's notes.
- Web unit tests: period parsing, formatters, segment labels, chart data
  shaping (RTL order). Browser check of the dashboard, reports and customers
  in Arabic and French, light and dark, desktop and mobile.

## 12. Calls I made (to check while reading)

1. Live SQL rather than roll-ups (§6).
2. Two explicit views, cash and cohort (§7); rates exclude in-progress orders.
3. Estimated profit includes carrier cost and return cost, excludes ad spend;
   visible only with `reports.financial`.
4. VIP = 3 delivered orders by default, wilaya rates need 10 finished
   shipments by default (both settings).
5. No Algeria map in this phase (§3).
6. Motion with `motion` + Recharts, no GSAP.
7. Store time zone fixed to Africa/Algiers in contracts.

## 13. Data sources (for the builder)

| Need | Source |
| --- | --- |
| Order dates and states | `orders`: `created_at`, `confirmed_at`, `shipped_at`, `delivered_at`, `cancelled_at`, `returned_at`, `status`, `total`, `wilaya_id`, `wilaya_name` |
| Product lines and cost | `order_items`: `variant_id`, `quantity`, `line_total`, `unit_cost` (snapshot at sale), `returned_qty` |
| Calls | `verification_attempts`: `agent_id`, `channel = 'call'`, `outcome` (`confirmed`, `confirmed_modified`, `cancelled`, `no_answer`, …), `attempt_no` |
| Carriers | `shipments`: `provider_id`, `picked_up_at`, `delivered_at`, `status`, `carrier_cost` |
| Returns | `returns`: `received_at`, `status`, `return_cost` |
| Campaigns | `order_attributions` (last-touch `source`, `medium`, `campaign`) |
| Customers | `customers`, `customer_risk_profiles` (counts, `delivered_amount`, risk), `customer_notes`, `watchlist_entries`, `customer_accounts` |
| Attention | orders (`awaiting_confirmation` not locked, `callback_at` due, `confirmation_status = manual_review`), shipments `creation_unknown`, returns `received` / `inspected`, inventory items under `low_stock_threshold` |
| Phone search | `normalizeAlgerianPhone` (`@nuvora/validation`) to E.164, then match `customers.phone_e164` |

## 14. Left to the builder

Exact component split, query shapes and SQL, chart component details, copy
wording within the design system's voice, skeleton shapes, and the order of
tasks in the plan.
