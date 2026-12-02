# Phase 5 — Dashboard, reports and customers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A COD-truthful dashboard (the "cash band"), six reports with CSV export, and a customers module covering every customer, guest or not.

**Architecture:** Read-only `analytics` API module computing live SQL aggregates over indexed date columns (cash view by `delivered_at`, cohort view by `created_at`), a `customers-admin` API module, and three web areas (`features/dashboard`, `features/reports`, `features/customers`) on Recharts through the shadcn `chart` component, with one orchestrated opening animation using `motion`.

**Tech Stack:** NestJS 12, Prisma 6 / PostgreSQL 16 (`$queryRaw` with `Prisma.sql`), Next.js 16, Recharts 2 via shadcn `chart`, `motion` 14, TanStack Query + Table, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-phase-5-dashboard-reports-customers-design.md`

## Global Constraints

- Store time zone: `STORE_TIME_ZONE = 'Africa/Algiers'` (contracts). Days, "today", periods are Algiers calendar days; SQL buckets with `AT TIME ZONE 'Africa/Algiers'`.
- Periods: `from` / `to` are `YYYY-MM-DD` Algiers dates, inclusive; default the last 30 days ending today; at most 366 days; `from > to` or longer → `400 invalid_period`; `to` after today is clipped to today.
- Cash view = orders with `delivered_at` in the period; cohort view = orders with `created_at` in the period. Never mixed in one figure (spec §7 table is the definition of every figure).
- Rates are numbers in `[0, 1]` or `null` when the denominator is 0; confirmation rate = confirmed ÷ (confirmed + cancelled at confirmation); delivery rate = delivered ÷ (delivered + refused/returned) among shipped orders that ended.
- Money: decimal strings with 2 decimals (DZD); never floats in contracts.
- Profit only when the caller holds `reports.financial`; otherwise the field is `null` (not omitted, not zero).
- Settings: `reports.minShipmentsForRate` int default 10 (min 1, max 1000); `customers.vipMinDeliveredOrders` int default 3 (min 2, max 100).
- Permissions: dashboard, reports `reports.read`; customers read `customers.read`; notes `customers.write`; risk actions reuse the risk module (`customers.manage_risk`).
- Every staff change audited (`customer.note_added`). Migrations additive with `rollback.sql`, numbered from `0029`.
- Design: NUVORA tokens only — Spruce `#131921`, Aurora `#232f3e`, Dawn `#ff9900` (Dawn reserved for delivered money and the delivered stage), Sora for headings and numbers (tabular), Manrope / Cairo text; light and dark; AR (RTL, default) / FR / EN; contrast ≥ 4.5:1.
- Motion (spec §8.2): count-up 900 ms ease-out cubic on first load, 400 ms tween on period change; pipeline bars 700 ms each, 100 ms apart, in reading direction; trend draws once (1 s) after the band; nothing else animates on its own; `prefers-reduced-motion` → final state instantly.
- After every task: API `test`, `test:e2e` (when the API changed), `lint`, `check-types`; web `test`, `lint`, `check-types` (when the web changed); one commit per task with the attribution line. Never stage the owner's storefront / user-form edits: for `apps/web/src/i18n/dictionaries/{ar,en,fr}.ts` stage only this task's lines (HEAD + this task's insertions, as done in Phase 4).

## Review Focus

1. Empty store or empty period → every figure renders "—" or an empty-state sentence; no `NaN`, no division by zero, no `0 %` delivery rate from zero shipments. (Tasks 2, 6, 7)
2. An order placed before the period but delivered inside it → counted in delivered money, absent from the cohort pipeline; an order with two shipment attempts → carrier cost counted per shipment that ended in the period, never twice. (Task 2)
3. Phone search with a partial or differently formatted number (`0555 12`, `+213555`, `555123456`) → matches by normalised digits, never `400`. (Task 4)
4. Customers created before risk profiles existed (no `customer_risk_profiles` row) → listed with zeros, segment "new" or none, never dropped by an inner join. (Task 4)
5. Calls by a deleted staff member or by the system (`agent_id` null) → one "Unassigned" row in the confirmation report, not lost; products whose variant was deleted → named from the `order_items` snapshot. (Task 3)

---

## File structure

```
packages/contracts/src/analytics.ts            STORE_TIME_ZONE, period, overview, attention, report row types
packages/contracts/src/customers-admin.ts      segments, list / detail / notes types
packages/contracts/src/settings.ts             + reports, customers namespaces
packages/database/prisma/migrations/0029_analytics_indexes/{migration,rollback}.sql
apps/api/src/modules/analytics/
  period.ts (+ period.spec.ts)                 resolvePeriod
  sql.ts                                       shared SQL fragments (Algiers day, cohort/cash filters)
  overview.service.ts                          DashboardOverview
  attention.service.ts                         AttentionCounts
  reports.service.ts                           five reports
  csv.ts (+ csv.spec.ts)                       toCsv (BOM, CRLF, quoting)
  analytics.controller.ts, analytics.module.ts
apps/api/src/modules/customers-admin/
  customers-admin.service.ts, customers-admin.controller.ts, customers-admin.module.ts
apps/api/test/analytics.e2e-spec.ts, reports.e2e-spec.ts, customers-admin.e2e-spec.ts
apps/api/scripts/analytics-perf.ts             seeds 100 000 orders in a _test DB, times endpoints
apps/web/src/components/ui/chart.tsx           shadcn chart (CLI)
apps/web/src/features/analytics/               period.ts, period-picker.tsx, format.ts, count-up.tsx, api.ts
apps/web/src/features/dashboard/               model.ts, components/*
apps/web/src/features/reports/                 api.ts, model.ts, components/*
apps/web/src/features/customers/               api.ts, model.ts, components/*
apps/web/src/i18n/dictionaries/{dashboard,reports,customers}/{ar,en,fr}.ts
docs/architecture/REPORTS.md
```

---

### Task 1: Contracts, settings, period and indexes

**Files:**
- Create: `packages/contracts/src/analytics.ts`, `packages/contracts/src/customers-admin.ts`
- Modify: `packages/contracts/src/settings.ts`, `packages/contracts/src/index.ts`
- Create: `apps/api/src/modules/analytics/period.ts`, `apps/api/src/modules/analytics/period.spec.ts`
- Create: `packages/database/prisma/migrations/0029_analytics_indexes/migration.sql`, `rollback.sql`

**Interfaces:**
- Produces (contracts):
  ```ts
  export const STORE_TIME_ZONE = 'Africa/Algiers';
  export const MAX_PERIOD_DAYS = 366; export const DEFAULT_PERIOD_DAYS = 30;
  export type AnalyticsPeriodQuery = { from?: string; to?: string };      // YYYY-MM-DD, Algiers, inclusive
  export type ResolvedPeriod = { from: string; to: string; days: number };
  export type Compared<T> = { current: T; previous: T };
  export type PipelineCounts = { placed: number; awaitingConfirmation: number; confirmed: number; cancelledAtConfirmation: number; shipped: number; inTransit: number; delivered: number; refusedOrReturned: number };
  export type DashboardOverview = {
    period: ResolvedPeriod; previousPeriod: ResolvedPeriod;
    cash: { deliveredMoney: Compared<string>; deliveredOrders: Compared<number>; averageDeliveredOrder: Compared<string | null> };
    profit: { estimated: Compared<string>; deliveredUnits: number; unitsWithoutCost: number } | null;
    pipeline: Compared<PipelineCounts>;
    rates: { confirmation: Compared<number | null>; delivery: Compared<number | null> };
    daily: { date: string; deliveredMoney: string; deliveredOrders: number }[];
    topProducts: { variantId: string | null; title: string; sku: string; deliveredUnits: number; deliveredMoney: string; returnRate: number | null }[];
    wilayas: { wilayaId: number; name: string; placed: number; finishedShipments: number; deliveryRate: number | null; belowAverage: boolean }[];
    campaigns: { source: string; campaign: string | null; orders: number; deliveryRate: number | null; deliveredMoney: string }[];
  };
  export const ATTENTION_KEYS = ['awaitingConfirmation', 'callbacksDue', 'heldForReview', 'unknownShipments', 'returnsToProcess', 'lowStock'] as const;
  export type AttentionCounts = Partial<Record<(typeof ATTENTION_KEYS)[number], number>>;
  export const REPORT_KINDS = ['sales', 'products', 'wilayas', 'confirmation', 'carriers'] as const;
  // one row type per report, columns exactly as spec §8.3; money as strings, rates number | null
  export type SalesReportRow, ProductsReportRow, WilayasReportRow, ConfirmationReportRow, CarriersReportRow;
  export type Report<Row> = { period: ResolvedPeriod; rows: Row[] };
  ```
  `customers-admin.ts`: `CUSTOMER_SEGMENTS = ['new', 'returning', 'vip', 'at_risk', 'never_delivered']`, `CUSTOMER_SORTS = ['last_order', 'delivered_money', 'orders']`, `CustomerListQuery`, `CustomerListItem` (id, fullName, phone, wilayaName, orders, delivered, refused, deliveredMoney, lastOrderAt, riskLevel, hasAccount, segments), `CustomerListPage`, `CustomerDetail` (+ firstOrderAt, cancelled, deliveryRate, riskReasons, override, watchlisted, accountId, notes), `CustomerNoteView`, `AddCustomerNoteRequest = { body: string }` (1–2000 chars), `CustomerOrdersPage`.
- Produces (API): `resolvePeriod(query: AnalyticsPeriodQuery, now: Date): { period: ResolvedPeriod; previous: ResolvedPeriod; range: { from: Date; toExclusive: Date }; previousRange: { from: Date; toExclusive: Date } }` — throws `BadRequestException({ code: 'invalid_period' })`.

- [ ] **Step 1: Write `period.spec.ts`**: `defaults to the last 30 Algiers days ending today` (now `2026-11-30T23:30:00Z` → `to = '2026-12-01'`, `from = '2026-11-02'`, `range.from = 2026-11-01T23:00:00Z`); `previous period has the same length and ends the day before`; `to in the future is clipped to today`; `from after to → invalid_period`; `367 days → invalid_period`; `malformed date → invalid_period`.
- [ ] **Step 2: Run** `pnpm --filter @nuvora/api exec vitest run src/modules/analytics/period.spec.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the contracts, the two settings namespaces (spec values above, with descriptions), and `resolvePeriod` (find the UTC instant of an Algiers midnight with `Intl.DateTimeFormat` in `STORE_TIME_ZONE`, not a hard-coded offset).
- [ ] **Step 4: Migration `0029_analytics_indexes`**: `CREATE INDEX "orders_delivered_at_idx" ON "orders" ("delivered_at") WHERE "delivered_at" IS NOT NULL;` and the same for `confirmed_at`, `shipped_at`; `shipments_delivered_at_idx` on `shipments(delivered_at)` where not null; rollback drops them. Apply to the test DB through the e2e global setup and to dev with `pnpm db:deploy`.
- [ ] **Step 5: Run** the period spec, `settings-validation.spec.ts`, contracts build, API `check-types` — Expected: PASS.
- [ ] **Step 6: Commit** `feat(analytics): period, contracts, settings and date indexes`.

### Task 2: Dashboard overview API

**Files:**
- Create: `apps/api/src/modules/analytics/sql.ts`, `overview.service.ts`, `analytics.controller.ts`, `analytics.module.ts`; register in `app.module.ts`
- Test: `apps/api/test/analytics.e2e-spec.ts`

**Interfaces:**
- Consumes: Task 1 contracts and `resolvePeriod`; `AttributionReportService` (G1) for campaigns; `SettingsService.get('reports')`.
- Produces: `GET /analytics/overview?from&to` (`reports.read`) → `DashboardOverview`; `OverviewService.overview(query, staff: { permissions: ReadonlySet<PermissionKey> }, now: Date)`.

- [ ] **Step 1: Write `analytics.e2e-spec.ts`** with a fixture builder that inserts orders with explicit timestamps (bypassing the state machine through Prisma, statuses consistent): wilaya 80 / commune 8001, two variants (one with `unit_cost`, one without). Tests:
  - `delivered money is the cash view`: an order created 40 days ago and delivered 3 days ago counts in `cash.deliveredMoney`, not in `pipeline.current.placed`.
  - `pipeline follows orders placed in the period` with exact counts for a fixture of 10 orders: 2 awaiting, 3 cancelled at confirmation, 5 confirmed → 4 shipped → 2 delivered, 1 refused, 1 in transit; `rates.confirmation.current = 5/8`, `rates.delivery.current = 2/3`.
  - `Algiers day boundary`: delivered at `…T23:30:00Z` is in the next Algiers day in `daily`.
  - `previous period compared`.
  - `profit null without reports.financial` (order_manager) and present for owner: `estimated = delivered money − unit costs − carrier costs of shipments ended in period − return costs received in period`; `unitsWithoutCost` counts the variant without cost; an order with two shipments (first `creation_failed`, second delivered) counts one carrier cost.
  - `wilaya rate hidden below the minimum`: a wilaya with 3 finished shipments has `deliveryRate: null`; `belowAverage` true when 10+ points under the store rate.
  - `empty period`: zeros, `null` rates, empty arrays (Review Focus 1).
  - `permissions`: `marketing_manager` has reports.read → 200; a user without it → 403.
- [ ] **Step 2: Run** `pnpm --filter @nuvora/api exec vitest run --config vitest.config.e2e.ts test/analytics.e2e-spec.ts` — Expected: FAIL (404).
- [ ] **Step 3: Implement** `sql.ts` (`algiersDay(column)`, `cashFilter(range)`, `cohortFilter(range)` as `Prisma.Sql` fragments) and `OverviewService` with one query per section, each filtering an indexed date column first; current and previous periods computed by the same function. Top lists: 5 products, 10 wilayas worst-rate first, 5 campaigns.
- [ ] **Step 4: Run** the e2e file — Expected: PASS.
- [ ] **Step 5: Commit** `feat(analytics): dashboard overview`.

### Task 3: Attention counts and reports API

**Files:**
- Create: `apps/api/src/modules/analytics/attention.service.ts`, `reports.service.ts`, `csv.ts`, `csv.spec.ts`; extend `analytics.controller.ts`
- Modify: `apps/api/src/modules/attribution/attribution.module.ts` (`format=csv` on `/reports/attribution`)
- Test: `apps/api/test/reports.e2e-spec.ts`

**Interfaces:**
- Produces: `GET /analytics/attention` → `AttentionCounts` (each key present only with its permission: awaitingConfirmation, callbacksDue `orders.confirm`; heldForReview, returnsToProcess `orders.read`; unknownShipments `shipping.read`; lowStock `inventory.read`); `GET /reports/:kind?from&to&format=csv|json` with `kind ∈ REPORT_KINDS` → `Report<Row>` or `text/csv`; `toCsv(columns: readonly string[], rows: readonly (readonly (string | number | null)[])[]): string` (BOM, CRLF, quotes doubled, formula-leading `= + - @` prefixed with `'`).

- [ ] **Step 1: Write `csv.spec.ts`**: `BOM and CRLF`, `quotes doubled and fields with commas quoted`, `formula injection neutralised ('=SUM(A1)' → "'=SUM(A1)")`, `null → empty`.
- [ ] **Step 2: Write `reports.e2e-spec.ts`**: one known fixture, then per report exact rows: `sales` (one row per Algiers day of the period, zeros included); `products` (delivered units, return rate = returned/delivered; a deleted variant still named from `order_items` — Review Focus 5); `wilayas` (average delivery days from `shipped_at` to `delivered_at`); `confirmation` (per agent calls / confirmed / cancelled / no answer / rate / average attempts; calls with `agent_id` null in one row with `staffName: null` — Review Focus 5); `carriers` (delivery rate, average days handover → delivered); `format=csv` returns `text/csv` with the header row; product margin columns only with `reports.financial`; `attention` keys per role (order_manager vs inventory_manager); unknown kind → 404.
- [ ] **Step 3: Run** both — Expected: FAIL.
- [ ] **Step 4: Implement** `toCsv`, `AttentionService`, `ReportsService` (one method per kind, same period and SQL fragments as Task 2), the controller routes, and `format=csv` on the attribution report.
- [ ] **Step 5: Run** — Expected: PASS.
- [ ] **Step 6: Commit** `feat(analytics): attention counts and reports with CSV`.

### Task 4: Customers list API

**Files:**
- Create: `apps/api/src/modules/customers-admin/customers-admin.service.ts`, `customers-admin.controller.ts`, `customers-admin.module.ts`; register in `app.module.ts`
- Test: `apps/api/test/customers-admin.e2e-spec.ts`

**Interfaces:**
- Produces: `GET /customers?q&segment&wilayaId&sort&page` (`customers.read`) → `CustomerListPage` (page size 25); `CustomersAdminService.list(query: CustomerListQuery, now: Date)`; `segmentsOf(profile, vipMin: number, atRisk: boolean): CustomerSegment[]` (exported pure function).

- [ ] **Step 1: Write tests**: `search by name (case- and accent-insensitive)`; `search by phone in any format` (`0555 12 34 56`, `+213555123456`, partial `0555 12` matches by digit prefix — Review Focus 3); `segments` (new = 1 order; returning = ≥ 2 delivered; vip = ≥ setting; at_risk = high risk, blocked override or active watchlist; never_delivered = ≥ 2 orders and 0 delivered) including a VIP setting change to 5; `customer without risk profile listed with zeros` (Review Focus 4); `wilaya filter uses the last order's wilaya`; `sort by delivered money`; `deleted customers (deleted_at) excluded`; `403 without customers.read`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**: phone input → digits; if `normalizeAlgerianPhone` gives E.164 match exactly, else match `phone_e164` by `LIKE '+213' || national-digit-prefix || '%'` and `phone_raw` digits; LEFT JOIN risk profiles; segment filters as SQL predicates mirroring `segmentsOf`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(customers): customer list with search and segments`.

### Task 5: Customer detail, orders and notes API

**Files:**
- Modify: `customers-admin.service.ts`, `customers-admin.controller.ts`; `apps/api/src/modules/audit/audit.service.ts` (`customer.note_added`, entity `customer`)
- Test: `apps/api/test/customers-admin.e2e-spec.ts`

**Interfaces:**
- Produces: `GET /customers/:id` → `CustomerDetail`; `GET /customers/:id/orders?page` → `CustomerOrdersPage` (newest first, 20 per page, each with orderNumber, createdAt, status, total, wilayaName); `POST /customers/:id/notes` (`customers.write`) body `AddCustomerNoteRequest` → `CustomerNoteView` (201).

- [ ] **Step 1: Write tests**: `detail with numbers, risk reasons and account link`; `watchlisted flag from an active entry on the phone`; `orders paginated newest first`; `note added, trimmed, audited, author shown`; `note of 0 or 2001 chars → 400`; `note without customers.write → 403`; `unknown customer → 404`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the three endpoints.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(customers): customer page data and staff notes`.

### Task 6: Performance check

**Files:**
- Create: `apps/api/scripts/analytics-perf.ts`; add `"perf:analytics": "tsx scripts/analytics-perf.ts"` to `apps/api/package.json`
- Modify: this plan's "Performance notes" section (bottom)

- [ ] **Step 1: Write the script**: refuses to run unless `DATABASE_URL_TEST` names a database ending in `_test`; seeds 100 000 orders over 365 days with items, shipments, attributions and 30 000 customers in batches; boots the API context; times `overview` (30 days, 365 days), each report (30 days) and `customers.list` (search by phone, by name) five times; prints median ms and `EXPLAIN (ANALYZE, BUFFERS)` of the slowest query; deletes what it seeded.
- [ ] **Step 2: Run** `pnpm --filter @nuvora/api perf:analytics` — Expected: overview 30 days median < 300 ms; otherwise add the missing index (new migration `0030_*`) or rewrite the query, and re-run.
- [ ] **Step 3: Record** timings and plans under "Performance notes".
- [ ] **Step 4: Commit** `perf(analytics): measured against 100 000 orders`.

### Task 7: Web foundations

**Files:**
- Create: `apps/web/src/components/ui/chart.tsx` (run `pnpm dlx shadcn@latest add chart` in `apps/web`), `apps/web/src/features/analytics/{period.ts,period.test.ts,period-picker.tsx,format.ts,format.test.ts,count-up.tsx,api.ts}`
- Create: `apps/web/src/i18n/dictionaries/{dashboard,reports,customers}/{en,ar,fr}.ts`; register them in `dictionaries/{en,ar,fr}.ts` (stage only those lines)
- Modify: `apps/web/src/features/admin/navigation.ts` (live items Reports `/reports` `reports.read`, Customers `/customers` `customers.read`), `apps/web/src/config/capabilities.ts` (remove `customers`, `reports` from `PLANNED_ADMIN_MODULES` and their planned-module copy and icons)

**Interfaces:**
- Produces:
  `periodFromParams(params: URLSearchParams): PeriodSelection` where `PeriodSelection = { kind: 'today' | '7d' | '30d' | 'month' } | { kind: 'custom'; from: string; to: string }`; `paramsFromPeriod(selection): URLSearchParams`; `queryOf(selection, today: string): AnalyticsPeriodQuery`;
  `formatMoney(locale, value: string): string` ("1 284 600 دج" / "1 284 600 DA" / "DZD 1,284,600"), `formatRate(locale, value: number | null): string` ("—" for null), `formatChange(value: number | null, kind: 'pct' | 'points')`;
  `<PeriodPicker value onChange />`; `<CountUp value: number format: (n: number) => string />` (first mount 900 ms from 0, later changes 400 ms from the previous value, `useReducedMotion` → static);
  `analyticsApi.overview(query)`, `analyticsApi.attention()`, `analyticsApi.report(kind, query)`, `analyticsApi.reportCsv(kind, query)`.

- [ ] **Step 1: Write `period.test.ts`** (`30d default`, `custom round trip`, `invalid custom falls back to 30d`, `month = first of month to today`) and `format.test.ts` (each locale's money, `—` for null rates, `+12 %` / `−3 pts`).
- [ ] **Step 2: Run** `pnpm --filter @nuvora/web exec vitest run src/features/analytics` — Expected: FAIL.
- [ ] **Step 3: Implement** the files above; chart colours read the design tokens (`--color-dawn`, Spruce / Aurora ramps) through the shadcn `ChartConfig`.
- [ ] **Step 4: Run** web `test`, `lint`, `check-types` — Expected: PASS (update `access.test.ts` / `products.test.ts` expectations for the removed planned modules).
- [ ] **Step 5: Commit** `feat(web): analytics foundations, chart component and navigation`.

### Task 8: Dashboard — the cash band

**Files:**
- Create: `apps/web/src/features/dashboard/{model.ts,model.test.ts}`, `components/{dashboard-screen.tsx,cash-band.tsx,pipeline.tsx}`
- Modify: `apps/web/src/features/admin/overview/overview-screen.tsx` (render `DashboardScreen` above the existing cards when the user has `reports.read`; others see today's overview), `apps/web/src/app/[lang]/admin/page.tsx` if a `Suspense` boundary is needed for `useSearchParams`

**Interfaces:**
- Consumes: Task 7 (`PeriodPicker`, `CountUp`, `formatMoney`, `analyticsApi.overview`).
- Produces: `pipelineStages(p: PipelineCounts): { key: 'placed' | 'confirmed' | 'shipped' | 'delivered'; count: number; share: number; conversion: number | null; leak: { key: 'cancelledAtConfirmation' | 'refusedOrReturned'; count: number } | null; pending: { key: 'awaitingConfirmation' | 'inTransit'; count: number } | null }[]` (`share` = count ÷ placed, 0 when placed is 0).

- [ ] **Step 1: Write `model.test.ts`**: stage shares and conversions for the Task 2 fixture numbers; leaks under confirmed and delivered; pending counts; `placed = 0` → all shares 0, conversions null.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `pipelineStages`, then the band: Spruce panel, period picker (URL state), delivered money in Sora with `CountUp` in Dawn, change chip, profit with "incomplete" note when `unitsWithoutCost > 0` (only when `profit` not null); pipeline row of four stages, bars scaled by `share`, growing with `motion` (`scaleX` from the reading-direction edge, 700 ms, 100 ms stagger), leaks as red chips, pending as muted text; skeleton of the same shape; error with retry.
- [ ] **Step 4: Run** web checks — Expected: PASS. Browser check: `/ar/admin` and `/fr/admin`, light and dark, 1280 px and 375 px, reduced motion on and off; screenshot.
- [ ] **Step 5: Commit** `feat(web): dashboard cash band and COD pipeline`.

### Task 9: Dashboard — sections below the band

**Files:**
- Create: `apps/web/src/features/dashboard/components/{attention-card.tsx,daily-trend.tsx,top-products.tsx,wilaya-rates.tsx,top-campaigns.tsx}`
- Modify: `dashboard-screen.tsx`

**Interfaces:**
- Consumes: `DashboardOverview`, `AttentionCounts`, `analyticsApi.attention`; links: call queue, orders list tabs (`to_confirm`, `callbacks`, `held`), returns (`?show=open`), products (low stock filter), shipments unknown → orders list.
- Produces: `attentionItems(counts: AttentionCounts): { key; count; href }[]` (only present keys, zero counts kept but muted).

- [ ] **Step 1: Write tests** for `attentionItems` (absent keys hidden; order fixed as `ATTENTION_KEYS`) and the trend's data shaping (RTL reverses the x order).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the five sections (white cards, no decorative shadow): area chart with Dawn line drawing once after the band, tooltip money + orders; products with return rate; wilayas worst-first with red bar + "below average" label; campaigns with delivery rate; each section's empty sentence. Every chart has a visually hidden text summary (e.g. "Delivered money rose from 28 000 to 72 000 DA over 30 days") and colour is never the only signal.
- [ ] **Step 4: Run** web checks; browser check as Task 8 Step 4.
- [ ] **Step 5: Commit** `feat(web): dashboard attention, trend, products, wilayas and campaigns`.

### Task 10: Reports page

**Files:**
- Create: `apps/web/src/app/[lang]/admin/reports/page.tsx`, `apps/web/src/features/reports/{api.ts,model.ts,model.test.ts}`, `components/{reports-screen.tsx,report-table.tsx,report-chart.tsx}`

**Interfaces:**
- Consumes: `analyticsApi.report`, `analyticsApi.reportCsv`, attribution report, `PeriodPicker`, `downloadCsv` (orders-admin model).
- Produces: `columnsFor(kind, canSeeFinancial: boolean)` returning TanStack column definitions.

- [ ] **Step 1: Write `model.test.ts`**: tab from URL (`?tab=wilayas`, unknown → `sales`); margin columns only with `reports.financial`; CSV filename `report-<kind>-<from>-<to>.csv`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the page: period picker, tabs (six, in the URL), one small chart per tab as spec §8.3, sortable table, Export CSV button.
- [ ] **Step 4: Run** web checks; browser check of each tab in Arabic and French.
- [ ] **Step 5: Commit** `feat(web): reports with CSV export`.

### Task 11: Customers screens

**Files:**
- Create: `apps/web/src/app/[lang]/admin/customers/page.tsx`, `apps/web/src/features/customers/{api.ts,model.ts,model.test.ts}`, `components/{customers-screen.tsx,customer-detail-screen.tsx,customer-notes.tsx}`
- Modify: `apps/web/src/features/customer-accounts/components/customer-account-detail-screen.tsx` (link to the customer page)

**Interfaces:**
- Consumes: Tasks 4–5 endpoints; risk module endpoints for watchlist / override actions (existing `riskApi`).
- Produces: `CUSTOMER_PARAM = 'customer'` (detail at `/admin/customers?customer=<id>`, like orders); `listStateFromParams` / `paramsFromListState` (q, segment, wilayaId, sort, page).

- [ ] **Step 1: Write `model.test.ts`**: list state round trip; segment badge order; `tel:` link built from E.164.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the list (search debounced 300 ms, segment and wilaya filters, sort, pagination, risk and account badges) and the customer page (numbers, order history paginated with links to orders, notes with add form for `customers.write`, risk actions for `customers.manage_risk`).
- [ ] **Step 4: Run** web checks; browser check: search by phone formats, add a note, open an order.
- [ ] **Step 5: Commit** `feat(web): customers list and customer page`.

### Task 12: Docs and full verification

**Files:**
- Create: `docs/architecture/REPORTS.md` (definitions table from spec §7, endpoints, performance notes, how to add a report)
- Modify: `docs/architecture/FRONTEND.md` (integration map, gaps), `docs/architecture/OVERVIEW.md` (page list)

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run** `pnpm build`, `pnpm lint`, `pnpm check-types`, API `test` and `test:e2e`, web `test` — Expected: all pass.
- [ ] **Step 3: Browser pass** of dashboard, reports, customers: AR / FR / EN, light / dark, 375 px; keyboard through period picker, tabs and filters; reduced motion.
- [ ] **Step 4: Commit** `docs(reports): dashboard, reports and customers`.

## Performance notes

Measured 2026-11-30 by `pnpm --filter @nuvora/api perf:analytics` (local PostgreSQL 16, Windows dev machine): 100 000 orders over 365 days, 30 000 customers, one line and (when shipped) one shipment per order, a third attributed. Medians of 5 runs after one warm-up:

| Call | Median |
| --- | --- |
| overview, 30 days | **99 ms** (budget 300 ms) |
| overview, 365 days | 568 ms |
| report sales / products / wilayas / confirmation / carriers, 30 days | 52 / 83 / 13 / 2 / 35 ms |
| customers, first page (sorted by last order) | 313 ms |
| customers, search by phone prefix / by name | 42 / 39 ms |

Plans: the cohort count uses an index-only scan on `orders_created_at_idx` (1.5 ms); delivered money a bitmap scan on the new partial `orders_delivered_at_idx` (4.8 ms). No extra index needed. The customers first page sorts every customer by their latest order (lateral lookup); if it grows past ~1 s on a much larger store, maintain `customers.last_order_at` at order creation and index it.
