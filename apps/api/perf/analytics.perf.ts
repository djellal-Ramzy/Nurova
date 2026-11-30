import { CustomersAdminService } from '../src/modules/customers-admin/customers-admin.service.js';
import { OverviewService } from '../src/modules/analytics/overview.service.js';
import { ReportsService } from '../src/modules/analytics/reports.service.js';
import { REPORT_KINDS, type PermissionKey } from '@nuvora/contracts';
import { createTestApp, ownerPrisma, resetDatabase, type TestContext } from '../test/support/harness.js';

/**
 * Phase 5 performance budget (spec §6): the overview answers in under
 * 300 ms for 30 days on a store with 100 000 orders. Seeds the _test
 * database with SQL, times each endpoint's service five times, prints the
 * medians and the plan of the cohort query, then empties the database.
 * Run: pnpm --filter @nuvora/api perf:analytics
 */
const ORDERS = 100_000;
const CUSTOMERS = 30_000;
const RUNS = 5;
const OVERVIEW_BUDGET_MS = 300;
const VIEWER = { permissions: new Set<PermissionKey>(['reports.read', 'reports.financial']) };
const THIRTY_DAYS = { from: '2026-10-31', to: '2026-11-29' };
const A_YEAR = { from: '2025-11-30', to: '2026-11-29' };
const NOW = new Date('2026-11-30T12:00:00Z');
const HALF = 2;
const LABEL_WIDTH = 40;

const median = (values: number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / HALF)] ?? 0;

const time = async (label: string, run: () => Promise<unknown>): Promise<number> => {
  await run(); // warm the plan cache and the buffers
  // One after the other: parallel runs would measure contention, not the query.
  const durations = await Array.from({ length: RUNS }).reduce<Promise<number[]>>(async (previous) => {
    const done = await previous;
    const started = performance.now();
    await run();
    return [...done, performance.now() - started];
  }, Promise.resolve([]));
  const result = Math.round(median(durations));
  console.log(`${label.padEnd(LABEL_WIDTH)} median ${result} ms`);
  return result;
};

describe('analytics performance (100 000 orders)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.prisma);
    const owner = ownerPrisma();
    const started = performance.now();
    await owner.$executeRawUnsafe(`
      INSERT INTO customers (phone_e164, full_name, created_at, updated_at)
      SELECT '+21355' || lpad(g::text, 7, '0'), 'Client ' || g, now(), now() FROM generate_series(1, ${CUSTOMERS}) g`);
    await owner.$executeRawUnsafe(`
      INSERT INTO products (status, created_at, updated_at) VALUES ('active', now(), now())`);
    await owner.$executeRawUnsafe(`
      INSERT INTO product_variants (product_id, sku, title, price, created_at, updated_at)
      SELECT (SELECT id FROM products LIMIT 1), 'PF-' || g, 'V' || g, 2500, now(), now() FROM generate_series(1, 50) g`);
    await owner.$executeRawUnsafe(`
      WITH c AS (SELECT id, phone_e164, full_name, row_number() OVER (ORDER BY id) AS n FROM customers),
           w AS (SELECT array_agg(id ORDER BY id) AS ids, array_agg(name_fr ORDER BY id) AS names FROM wilayas),
           g AS (SELECT g, random() AS r, timestamp '2025-11-30 12:00' + (random() * 365) * interval '1 day' AS created FROM generate_series(1, ${ORDERS}) g)
      INSERT INTO orders (order_number, customer_id, shipping_full_name, shipping_phone_e164, wilaya_id, wilaya_name, subtotal, total, cod_amount, status, created_at, confirmed_at, shipped_at, delivered_at, cancelled_at, updated_at)
      SELECT 'PF-' || g.g, c.id, c.full_name, c.phone_e164,
             w.ids[1 + g.g % array_length(w.ids, 1)], w.names[1 + g.g % array_length(w.ids, 1)],
             3000, 3000, 3000,
             CASE WHEN g.r < 0.55 THEN 'delivered' WHEN g.r < 0.65 THEN 'returned' WHEN g.r < 0.7 THEN 'shipped' WHEN g.r < 0.9 THEN 'cancelled' ELSE 'awaiting_confirmation' END,
             g.created,
             CASE WHEN g.r < 0.7 THEN g.created + interval '2 hours' END,
             CASE WHEN g.r < 0.7 THEN g.created + interval '1 day' END,
             CASE WHEN g.r < 0.55 THEN g.created + interval '3 days' END,
             CASE WHEN g.r >= 0.7 AND g.r < 0.9 THEN g.created + interval '3 hours' END,
             now()
        FROM g JOIN c ON c.n = 1 + g.g % ${CUSTOMERS} CROSS JOIN w`);
    await owner.$executeRawUnsafe(`
      INSERT INTO order_items (order_id, variant_id, product_title, sku, quantity, unit_price, list_price, line_total, unit_cost)
      SELECT o.id, v.id, 'Produit', v.sku, 1, 2400, 2400, 2400, 1000
        FROM orders o JOIN product_variants v ON v.sku = 'PF-' || (1 + (substr(o.order_number, 4)::int % 50))`);
    await owner.$executeRawUnsafe(`
      INSERT INTO shipments (order_id, provider_id, status, delivery_mode, idempotency_key, carrier_cost, picked_up_at, delivered_at, created_at, updated_at)
      SELECT o.id, (SELECT id FROM delivery_providers WHERE code = 'yalidine'),
             CASE WHEN o.delivered_at IS NOT NULL THEN 'delivered' WHEN o.status = 'returned' THEN 'returned_to_sender' ELSE 'in_transit' END,
             'home', 'shipment:' || o.id || ':1', 400, o.shipped_at, o.delivered_at, o.created_at, now()
        FROM orders o WHERE o.shipped_at IS NOT NULL`);
    await owner.$executeRawUnsafe(`
      INSERT INTO order_attributions (order_id, first_touch, last_touch, source, campaign)
      SELECT o.id, '{}'::jsonb, '{}'::jsonb, (ARRAY['facebook', 'tiktok', 'google'])[1 + substr(o.order_number, 4)::int % 3], 'c' || (substr(o.order_number, 4)::int % 7)
        FROM orders o WHERE substr(o.order_number, 4)::int % 3 = 0`);
    await owner.$executeRawUnsafe('ANALYZE');
    console.log(`seeded ${ORDERS} orders and ${CUSTOMERS} customers in ${Math.round(performance.now() - started)} ms`);
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.app.close();
  });

  it('times the overview, the reports and the customer list', async () => {
    const overview = ctx.app.get(OverviewService);
    const reports = ctx.app.get(ReportsService);
    const customers = ctx.app.get(CustomersAdminService);

    const overview30 = await time('overview, 30 days', () => overview.overview(THIRTY_DAYS, VIEWER, NOW));
    await time('overview, 365 days', () => overview.overview(A_YEAR, VIEWER, NOW));
    await REPORT_KINDS.reduce(async (previous, kind) => {
      await previous;
      await time(`report ${kind}, 30 days`, () => reports.report(kind, THIRTY_DAYS, VIEWER, NOW));
    }, Promise.resolve());
    await time('customers, first page', () => customers.list({}, NOW));
    await time('customers, search by phone prefix', () => customers.list({ q: '0550 000 1' }, NOW));
    await time('customers, search by name', () => customers.list({ q: 'client 1234' }, NOW));

    const plan = await ownerPrisma().$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(`
      EXPLAIN (ANALYZE, BUFFERS)
      SELECT COUNT(*) FROM orders o WHERE o.created_at >= '2026-10-30 23:00' AND o.created_at < '2026-11-29 23:00'`);
    console.log(plan.map((line) => line['QUERY PLAN']).join('\n'));
    const cash = await ownerPrisma().$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(`
      EXPLAIN (ANALYZE, BUFFERS)
      SELECT COUNT(*), SUM(o.total) FROM orders o WHERE o.delivered_at >= '2026-10-30 23:00' AND o.delivered_at < '2026-11-29 23:00'`);
    console.log(cash.map((line) => line['QUERY PLAN']).join('\n'));

    expect(overview30).toBeLessThan(OVERVIEW_BUDGET_MS);
  });
});
