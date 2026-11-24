# Phase 1 — Database hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native execution chosen). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make the audit trail tamper-resistant against the application itself, move sign-in throttling state out of the audit log, and close the remaining concurrency gaps in session and user management.

**Architecture:** The API stops connecting as a superuser. A least-privileged role `nuvora_app` gets DML grants only, minus UPDATE/DELETE/TRUNCATE on append-only tables; the table owner runs migrations. Sign-in attempts get their own table with a reserve-then-count protocol. Sessions record why and when they ended, and a maintenance task purges dead rows. Every audit row carries request id, user agent and outcome from a request context.

**Tech Stack:** NestJS 12, Prisma 6.19, PostgreSQL 18, Vitest, Supertest.

**Spec:** the phase-1 rows of the audit report (findings #2, #7, #9, #13, review items #8, #9) and the user's execution instructions (single store, keep existing data, safe migrations, tests first, no merge/push).

## Global Constraints

- Single store: no `storeId`, no tenancy.
- Additive migrations only: new tables, nullable columns, triggers. No drop, no rename, no `NOT NULL` without default. One concern per migration. Generated with `prisma migrate diff`, reviewed, applied with `prisma migrate deploy` (never `migrate dev`, never reset).
- Existing rows in `nuvora` (1 user, 6 audit rows, 4 sessions) must survive; the dev database is migrated only after the test database passes.
- Interactive transactions get an explicit timeout.
- Role passwords never in git: read from the environment.

## Review Focus

1. A deploy that migrates but forgets to re-grant → the app role cannot read a new table. `db:deploy` runs migrate + grants together; a test checks the app role can use every table.
2. Parallel failed sign-ins slipping past the limit → reserve-then-count; e2e test fires parallel attempts.
3. An attacker forging `X-Request-Id` to poison audit correlation → accept only `[A-Za-z0-9._-]{1,64}`, otherwise generate.
4. The e2e harness needing TRUNCATE on append-only tables → harness uses a separate owner connection; the API under test runs as the app role.
5. Purge deleting a live session → purge only rows revoked or expired more than the retention period ago; e2e test seeds both kinds.

---

### Task 1: Audit log columns and TRUNCATE protection
**Files:** `packages/database/prisma/schema.prisma` (AuditLog), `migrations/0003_audit_context_and_truncate_guard/migration.sql`
- Add nullable `user_agent`, `request_id`, `outcome` to `audit_logs`; index `(request_id)` partial `WHERE request_id IS NOT NULL`.
- `BEFORE TRUNCATE ... FOR EACH STATEMENT` triggers on `audit_logs`, `stock_movements`, `order_status_history` using `forbid_mutation()`.
- Test (e2e, owner connection): `TRUNCATE audit_logs` raises "append-only".

### Task 2: `auth_attempts` table
**Files:** schema (`AuthAttempt`), `migrations/0004_auth_attempts/migration.sql`
- Columns: `id` uuid v7, `identity_key`, `client_key`, `user_id` (FK users, SET NULL, indexed), `outcome` (`pending|failure|success|blocked`), `reason`, `ip_address`, `created_at`. Indexes `(identity_key, client_key, created_at)`, `(identity_key, created_at)`, `(user_id, client_key, created_at)`.

### Task 3: Sessions bookkeeping
**Files:** schema (Session), `migrations/0005_session_bookkeeping/migration.sql`
- Nullable `last_used_at`, `revoked_reason`.

### Task 4: Request context and richer audit rows
**Files:** `apps/api/src/common/request-context/*`, `audit.service.ts`, `app.setup.ts`
- `AsyncLocalStorage` middleware: `requestId` (incoming `X-Request-Id` if it matches the safe pattern, else UUID), `userAgent`; echoes `X-Request-Id`.
- `AuditService.record` fills `requestId`, `userAgent` from context and `outcome` from a total `Record<AuditAction, AuditOutcome>`.
- Tests: audit row of a login carries the request id sent by the client and outcome `success`; a forged id with spaces is replaced.

### Task 5: Sign-in attempts on `auth_attempts`
**Files:** `login-attempts.service.ts`, `auth.service.ts`
- `reserve(identityKey, client, userId, ip) → { attemptId, blocked }`: insert `pending`, then count `pending|failure` for (identity, client) since `max(window, last success from client)` and for identity since `max(window, last success)`; blocked rules unchanged (known client exempt from the ceiling).
- `settle(attemptId, outcome, reason?)`.
- Audit events stay (`auth.login_failed`, `_blocked`, `_succeeded`) but counting never reads `audit_logs`.
- Tests: existing lockout e2e stay green; new: 15 parallel failures from one client → at most `LOGIN_MAX_FAILURES` answered 401, the rest 429.

### Task 6: Revocation reasons, last use, maintenance purge
**Files:** `sessions.service.ts` (+ callers), `apps/api/src/modules/maintenance/*`
- Every revocation path passes a reason: `logout`, `logout_all`, `reuse_detected`, `expired`, `user_revoked`, `password_changed`, `password_reset`, `deactivated`, `deleted`, `email_changed`, `admin_revoked`.
- `rotate` sets `last_used_at`.
- `MaintenanceService.purge(now)`: delete sessions revoked/expired before `now - SESSION_RETENTION_DAYS` (30) and `auth_attempts` older than 90 days; runs every `MAINTENANCE_INTERVAL_MINUTES` (60, 0 = off) under `pg_try_advisory_lock`.
- Tests: reason recorded for logout and reuse; purge keeps live and recent rows, deletes old ones.

### Task 7: Users — lock the target row; explicit transaction timeouts
**Files:** `users.service.ts`, other services with `$transaction(async`
- Inside each mutating transaction: `SELECT … FOR UPDATE` on the target user, re-read its role, re-run `assertCanManage`.
- Test: a concurrent transaction promotes the target to owner while the request waits on the row lock → the request is refused (403), not applied.

### Task 8: Deduplicate access-denial audit rows
**Files:** `permissions.guard.ts`
- Skip the insert when the same actor was denied on the same route within 60 s.
- Test: two identical denials → one row.

### Task 9: Least-privileged database role
**Files:** `packages/database/scripts/provision-roles.ts`, `packages/database/scripts/deploy.ts`, `packages/database/package.json`, `apps/api/test/support/*`, `.env.example`
- `provision-roles.ts` (idempotent, run as owner): create/alter `APP_DB_ROLE` (default `nuvora_app`) LOGIN with `APP_DB_PASSWORD`; grant CONNECT, USAGE, SELECT/INSERT/UPDATE/DELETE on all tables, USAGE/SELECT on sequences, EXECUTE on functions; revoke UPDATE/DELETE/TRUNCATE on append-only tables and everything on `_prisma_migrations`; default privileges for future tables.
- `deploy.ts`: `prisma migrate deploy` with `DATABASE_MIGRATION_URL` (falls back to `DATABASE_URL`), then provision.
- e2e: global setup provisions `nuvora_app_test`; the API under test connects as that role; the harness resets data through an owner connection.
- Tests (as app role): UPDATE, DELETE, TRUNCATE on `audit_logs` → permission denied; `ALTER TABLE audit_logs DISABLE TRIGGER` → must be owner; whole e2e suite green as the app role.
