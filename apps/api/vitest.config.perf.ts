import { defineConfig } from 'vitest/config';

/** Seeding 100 000 orders takes a while; this run is manual (`pnpm perf:analytics`), never part of test:e2e. */
const PERF_TIMEOUT_MS = 600_000;

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['perf/**/*.perf.ts'],
    globalSetup: ['./test/support/global-setup.ts'],
    setupFiles: ['./test/support/setup-env.ts'],
    fileParallelism: false,
    // The timings and query plans are the point of this run.
    disableConsoleIntercept: true,
    testTimeout: PERF_TIMEOUT_MS,
    hookTimeout: PERF_TIMEOUT_MS,
  },
});
