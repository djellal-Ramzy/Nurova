import { disconnectOwnerPrisma } from './owner-prisma.js';
import { appRoleUrl, resolveTestDatabaseUrl } from './test-database-url.js';

/** Generous limit so suites are not throttled; the throttling test sets its own. */
const TEST_RATE_LIMIT = 1000;

// The API under test connects as the least-privileged role, like production;
// the harness keeps the owner connection for housekeeping only.
const ownerUrl = resolveTestDatabaseUrl();
process.env.TEST_OWNER_DATABASE_URL = ownerUrl;
process.env.DATABASE_URL = appRoleUrl(ownerUrl);
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef0123';
process.env.JWT_REFRESH_SECRET = 'test-refresh-pepper-0123456789abcdef012';
process.env.AUTH_COOKIE_SECURE = 'false';
process.env.AUTH_RATE_LIMIT_PER_MINUTE = String(TEST_RATE_LIMIT);
process.env.API_RATE_LIMIT_PER_MINUTE = String(TEST_RATE_LIMIT);
process.env.TRUST_PROXY = 'loopback';
// Tests call the purge directly; no background timer.
process.env.MAINTENANCE_INTERVAL_MINUTES = '0';
process.env.EMAIL_DISPATCH_INTERVAL_SECONDS = '0';
process.env.OUTBOX_INTERVAL_SECONDS = '0';
process.env.SHIPMENT_TRACKING_INTERVAL_SECONDS = '0';
process.env.SHIPPING_SYNC_INTERVAL_MINUTES = '0';
process.env.EMAIL_TRANSPORT = 'log';
// Google stays off unless a test installs the fake: never the developer's real client from .env.
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';
// Media storage is the in-memory fake (installed by createTestApp), never a real Cloudinary account.
process.env.CLOUDINARY_CLOUD_NAME = '';
process.env.CLOUDINARY_API_KEY = '';
process.env.CLOUDINARY_API_SECRET = '';
// A fixed test keyring for integration credentials (never a real key).
process.env.INTEGRATIONS_ENCRYPTION_KEYS = JSON.stringify({ 1: Buffer.alloc(32, 7).toString('base64') });
process.env.INTEGRATIONS_ENCRYPTION_ACTIVE_KEY = '1';
process.env.PRIVACY_HASH_KEY = 'test-privacy-hash-key-0123456789abcdef01';

afterAll(disconnectOwnerPrisma);
