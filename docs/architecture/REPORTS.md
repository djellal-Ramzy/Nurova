# Dashboard, reports and customers

Phase 5. Numbers are computed live in SQL from orders, shipments and returns
(no roll-up tables). Spec: `docs/superpowers/specs/2026-11-30-phase-5-dashboard-reports-customers-design.md`.

## Two views, never mixed in one figure

- **Cash view**: orders whose `delivered_at` falls in the period (money that
  arrived). Delivered money = Σ `orders.total`.
- **Cohort view**: orders whose `created_at` falls in the period, followed to
  where they stand now (the COD pipeline).

Days, "today" and periods are calendar days in `Africa/Algiers`
(`STORE_TIME_ZONE` in `@nuvora/contracts`); SQL converts with
`((col AT TIME ZONE 'UTC') AT TIME ZONE tz)::date`, so 23:30 UTC belongs to the
next Algiers day.

| Figure | Definition |
| --- | --- |
| Delivered money / orders | Cash: Σ `total` / count of orders delivered in the period. |
| Average delivered order | Delivered money ÷ delivered orders. |
| Placed | Cohort: orders created in the period. |
| Confirmed | Cohort: `confirmed_at` set. |
| Cancelled at confirmation | Cohort: cancelled with no `confirmed_at`. |
| Awaiting confirmation | Cohort: still `awaiting_confirmation`. |
| Shipped / Delivered | Cohort: `shipped_at` / `delivered_at` set. |
| Refused / returned | Cohort: reached `returning` or `returned` without delivery. |
| In transit | Cohort: shipped, not delivered, not returning or returned. |
| Confirmation rate | confirmed ÷ (confirmed + cancelled at confirmation); awaiting excluded. |
| Delivery rate | delivered ÷ (delivered + refused / returned); in transit excluded. |
| Return rate (product) | units returned ÷ units delivered. |
| Estimated profit | `reports.financial` only. Cash: delivered money − unit cost × quantity − carrier cost of shipments that ended in the period − return cost of returns received in the period. Marked incomplete when delivered units have no cost. Ad spend is not included. |
| Change vs previous | Same figure over the previous period of equal length: % for amounts and counts, points for rates. |

A rate with nothing decided is `null` and shows "—", never 0 %. Wilaya rates
need `reports.minShipmentsForRate` finished shipments (setting, default 10);
a wilaya under the store's rate by more than 10 points is "below average".

## Endpoints

| Endpoint | Permission | Notes |
| --- | --- | --- |
| `GET /analytics/overview?from&to` | `reports.read` | Cash band, pipeline, rates, daily money, top products, wilayas, campaigns; `profit` null without `reports.financial`. Default 30 days, at most 366. |
| `GET /analytics/attention` | `reports.read` | Counts of what waits now; each key only for staff who may act on it (`orders.confirm`, `orders.read`, `shipping.read`, `inventory.read`). |
| `GET /reports/{sales,products,wilayas,confirmation,carriers}?from&to[&format=csv]` | `reports.read` | Product margin only with `reports.financial`. |
| `GET /reports/attribution?from&to[&format=csv]` | `reports.read` | Instants, `to` exclusive; the web sends Algiers midnight (`+01:00`). |
| `GET /customers?q&segment&wilayaId&sort&page` | `customers.read` | `q` matches the name (accent-insensitive) or any Algerian phone format, also a leading part. |
| `GET /customers/:id`, `GET /customers/:id/orders?page` | `customers.read` | Numbers, risk picture, notes; order history paginated. |
| `POST /customers/:id/notes` | `customers.write` | Audited as `customer.note_added`. |

CSV: UTF-8 with BOM (Excel reads Arabic), CRLF, cells starting with `= + - @`
are prefixed with `'` so a spreadsheet never runs them. File name
`report-<kind>-<from>-<to>.csv`.

Segments are computed on read (setting `customers.vipMinDeliveredOrders`,
default 3): new, returning, VIP, at risk, never delivered.

## Web

- `/admin` shows the cash band and the sections below it to `reports.read`
  holders; the period is in the URL (`?period=7d`, or `?from&to`).
- `/admin/reports?tab=…` six tabs over the same period picker; sortable
  table, one chart with a text summary, Export CSV.
- `/admin/customers` list (filters in the URL) and `?customer=<id>` page.
- Motion: one moment per load (count-up, bars in reading direction, the trend
  drawing once); `prefers-reduced-motion` shows final states.

## Performance

Measured by `pnpm --filter @nuvora/api perf:analytics` on 100 000 orders over
365 days, 30 000 customers (local PostgreSQL 16): overview 30 days 99 ms
(budget 300 ms), 365 days 568 ms; reports 2–83 ms; customers first page
313 ms, phone or name search about 40 ms. Partial indexes on
`orders(delivered_at|confirmed_at|shipped_at)` and `shipments(delivered_at)`
(migration 0029). If the customers first page passes ~1 s on a larger store,
keep `customers.last_order_at` at order creation and index it.

## Adding a report

1. Add the kind to `REPORT_KINDS` and its row type to `ReportRowOf`
   (`packages/contracts/src/analytics.ts`).
2. Add its query to `ReportsService` and its CSV columns to `CSV_SHAPE`
   (`apps/api/src/modules/analytics/reports.service.ts`); pin the numbers on
   the analytics fixture in `apps/api/test/reports.e2e-spec.ts`.
3. Add the tab to `REPORT_TABS`, its columns to `COLUMNS` and its chart to
   `CHARTS` (`apps/web/src/features/reports/model.ts`), and the copy in
   `i18n/dictionaries/reports/{ar,fr,en}.ts`.
