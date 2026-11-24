import { resolveTestDatabaseUrl } from './test-database-url.js';

/** Generous limit so suites are not throttled; the throttling test sets its own. */
const TEST_RATE_LIMIT = 1000;

process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef0123';
process.env.JWT_REFRESH_SECRET = 'test-refresh-pepper-0123456789abcdef012';
process.env.AUTH_COOKIE_SECURE = 'false';
process.env.AUTH_RATE_LIMIT_PER_MINUTE = String(TEST_RATE_LIMIT);
process.env.API_RATE_LIMIT_PER_MINUTE = String(TEST_RATE_LIMIT);
process.env.TRUST_PROXY = 'loopback';
