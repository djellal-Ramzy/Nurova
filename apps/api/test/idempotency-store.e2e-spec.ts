import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
import { PrismaIdempotencyStore } from '../src/common/idempotency/prisma-idempotency.store.js';
import { createTestApp, type TestContext } from './support/harness.js';

/** Real time against the real database: the store reads the database clock, which a fake timer cannot move. */
const CASE_TIMEOUT_MS = 20_000;

/** The package's own contract suite (each method, owner fencing, expiry, races) against idempotency_keys. */
describe('Idempotency store (e2e)', () => {
  let ctx: TestContext;
  let store: PrismaIdempotencyStore;

  beforeAll(async () => {
    ctx = await createTestApp();
    store = ctx.app.get(PrismaIdempotencyStore);
  });

  beforeEach(async () => {
    await ctx.prisma.idempotencyKey.deleteMany();
  });

  afterAll(async () => {
    await ctx.prisma.idempotencyKey.deleteMany();
    await ctx.app.close();
  });

  const cases = idempotencyStoreContract(() => store, { concurrent: true });

  it.each(cases.map((contractCase) => [contractCase.name, contractCase] as const))('%s', async (_name, contractCase) => contractCase.run(), CASE_TIMEOUT_MS);
});
