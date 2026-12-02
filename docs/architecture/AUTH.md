# Authentication, sessions and RBAC

Back-office identity for the NUVORA API (`apps/api`). There is no public
registration: accounts are created by authorized staff, and the first owner by
the seed.

## Building blocks

| Concern | Where |
| --- | --- |
| Permission catalog, system roles, API contracts | `packages/contracts/src/access-control.ts`, `auth.ts` |
| Password policy, e-mail normalisation | `packages/validation/src/password-policy.ts` |
| Argon2id parameters, RBAC seed, owner bootstrap | `packages/database/src/` |
| Settings, hashing, refresh-token codec | `apps/api/src/common/security/` |
| `@Public`, `@RequirePermissions`, `@CurrentUser`, `@RequestMeta`, privilege rules | `apps/api/src/common/auth/` |
| Login, refresh, logout, guards, cookies | `apps/api/src/modules/auth/` |
| Sessions, users, roles, audit | `apps/api/src/modules/{sessions,users,roles,audit}/` |

The database schema was **not** changed. Everything uses the existing `users`,
`roles`, `permissions`, `role_permissions`, `sessions` and `audit_logs` tables.

## Token lifecycle

```
login ──► Session row (refresh_token_hash = HMAC(secret))
      ├─► access token  (JWT HS256, 15 min, claims: sub, sid, typ=access) → response body
      └─► refresh token "<sessionId>.<secret>" → HttpOnly cookie, path /api/auth

request ──► Authorization: Bearer <access>
            AccessTokenGuard: verify JWT → load session+user+role+permissions (1 query)
            reject if session revoked/expired or user inactive/deleted

refresh ──► cookie + CSRF header
            look up session by id → compare HMAC(secret) in constant time
            match      → compare-and-swap new hash, new cookie, new access token
            mismatch   → token was already rotated = reuse → revoke the session (401)
```

- **Access token**: short-lived, never stored. It is bound to its session
  (`sid`), so logout, revocation, deactivation or a password change kill it
  immediately, because the guard checks the session on every request.
- **Refresh token**: 256-bit random secret. Only `HMAC-SHA256(JWT_REFRESH_SECRET, secret)`
  is stored. Rotated on every use. Idle lifetime 7 days, sliding; absolute
  lifetime 30 days from login.
- **Reuse detection**: because the session id travels inside the token, an old
  secret still finds its session. Presenting it revokes that session, logging
  out both the attacker and the legitimate holder, and writes
  `auth.refresh_reuse_detected`. Concurrent refreshes with the same token are
  resolved by a compare-and-swap, so exactly one can win.
  **Frontend requirement:** serialise refresh calls (a single in-flight
  promise shared across tabs/requests). Two parallel refreshes look like reuse.

## Cookies and CSRF

| Cookie | Flags | Purpose |
| --- | --- | --- |
| `nv_rt` (`__Secure-nv_rt` when Secure) | HttpOnly, SameSite=Strict, Path=/api/auth | refresh token |
| `nv_csrf` (`__Secure-nv_csrf` when Secure) | readable by JS, SameSite=Strict, Path=/ | CSRF token |

The only endpoints authenticated by cookie are `POST /auth/refresh` and
`POST /auth/logout`. They require the `x-csrf-token` header to equal the
`nv_csrf` cookie (double submit), on top of SameSite=Strict. Every other route
authenticates with a Bearer header, which browsers never attach automatically,
so it is not CSRF-exposed.

`Secure` defaults to on when `NODE_ENV=production` (`AUTH_COOKIE_SECURE` to
override). If the admin UI and the API live on different subdomains, set
`AUTH_COOKIE_DOMAIN` (e.g. `.myshop.dz`) so the UI can read the CSRF cookie,
and list the UI origin in `WEB_ORIGIN` (CORS with credentials).

## Brute-force protection

1. **Per client, all routes together**: `@nestjs/throttler` as a global guard,
   `API_RATE_LIMIT_PER_MINUTE` (default 300) — one budget per client IP shared by
   every route (the library's default key is per route; ours is not). The
   health check is exempt. Routes marked `@AuthRateLimited()` (login, refresh,
   logout, change-password) also get the strict `AUTH_RATE_LIMIT_PER_MINUTE`
   (default 10), counted per route. A "client" is the IP, with IPv6 grouped
   by /64. It is per **egress IP**, not per user: staff behind one office NAT
   share it. Set `TRUST_PROXY` behind a reverse proxy, or every client shares
   the proxy's IP (the API warns at startup in production when it is unset).
   Counters are in memory, per instance: use a shared store (Redis) with
   several instances.
2. **Per account and client**: after `LOGIN_MAX_FAILURES` failures (default 10)
   for one e-mail **from one client** (same IP / IPv6 /64) within
   `LOGIN_FAILURE_WINDOW_MINUTES`, that client gets 429. The count restarts
   only after a successful sign-in from that same client. An attacker who
   knows an e-mail therefore locks only themselves out.
3. **Per account, all clients**: `LOGIN_MAX_FAILURES_PER_IDENTITY` (default
   100) failures from every client together block the e-mail — **except from
   clients the user already signed in from in the last 90 days**, so the
   owner keeps access from their usual places during a distributed attack.
   Attempts live in `auth_attempts` (not in the audit log, which only gets
   the events), keyed by SHA-256 of the normalised e-mail, so unknown and
   existing e-mails behave identically and no non-user e-mail is stored.
   **Reserve-then-count**: each attempt first inserts a `pending` row, then
   counts pending + failed rows including its own, so parallel attempts see
   each other (16 parallel → at most 10 evaluated). An MFA-enabled account
   signing in with the right password counts as a failure and never resets
   the lockout. A sign-in that fails on the server after its reservation
   (transaction error, crash) is settled as `error` and never counted, so
   our own failures cannot lock out a user with the right password; rows a
   crash left `pending` for over 5 minutes are settled `error` by the
   maintenance purge. A successful attempt is settled in the same
   transaction as its session. Rows are purged after
   `AUTH_ATTEMPT_RETENTION_DAYS` (≥ 90).
4. **No enumeration**: one generic 401 message for unknown e-mail, wrong
   password, inactive or deleted account. A full Argon2 verification always
   runs, against a dummy hash if the e-mail is unknown.

## Passwords

Argon2id, 19 MiB memory, 2 iterations, 1 lane (OWASP baseline;
`ARGON2ID_PARAMS`). Stored hashes with other parameters are upgraded
transparently on the next successful login.

Policy (`PASSWORD_MIN_LENGTH`, default 12; `PASSWORD_MIN_CHAR_CLASSES`,
default 3 of lower/upper/digit/symbol; max 128). Passwords containing the
e-mail local part or a part of the name are refused, as are a few common
passwords. The API returns every violation at once (`code: "password_policy"`).

## RBAC

```ts
@Controller('orders')
@RequirePermissions('orders.read')          // class level
export class OrdersController {
  @Post(':id/cancel')
  @RequirePermissions('orders.cancel')       // + method level: both required
  cancel(@CurrentUser() user: AuthenticatedUser) { … }
}
```

- Two global guards, in order: `AccessTokenGuard` (everything requires a
  token unless `@Public()`), then `PermissionsGuard` (every listed permission
  must be held). Every route must declare its access with exactly one of
  `@Public()`, `@RequirePermissions(...)` or `@Authenticated()` (any signed-in
  user; reserved for the caller's own account: profile, password, sessions).
  The rule lives in `src/common/auth/route-access.ts` and is enforced twice:
  `PermissionsGuard` **refuses** (403, logged as an error) a route that
  declares nothing or contradictory markers — fail closed — and
  `route-access.spec.ts` walks every controller of `AppModule` so such a route
  never ships.
- Every 403 from `PermissionsGuard` is audited as `auth.access_denied`
  (entity `route`, id = method + route pattern, `after.missing` = the missing
  permissions).
- Permissions are reloaded from the database on every request. Granting or
  revoking takes effect on the caller's next request, without a new login.
- Permission keys are a typed union (`PermissionKey`); a typo fails
  compilation.

### Privilege rules (enforced in services, not only by guards)

`actorDominatesRole(actor, role)`: an actor may act on a role only if the
role's permissions are a subset of the actor's own. The owner role can only be
handled by an owner.

| Operation | Additional rules |
| --- | --- |
| Create user / assign role | target role must be dominated by the actor |
| Update / status / reset password / delete / revoke sessions | target's current role must be dominated |
| Own account | cannot change own role, status, delete self, or admin-reset own password |
| Edit role permissions | not the owner role, not your own role, role must be dominated, can only grant permissions you hold |
| Last owner | deactivating, deleting or demoting an active owner fails with 409 if no other active owner remains (serialised by an advisory lock) |

### System roles and default permissions

| Role | Defaults |
| --- | --- |
| `owner` | everything, always (re-synchronised by every seed run, not editable) |
| `administrator` | everything except `roles.manage`, `integrations.manage` |
| `order_manager` | orders.\*, customers.read/write, shipping.read/manage, products.read, inventory.read, reports.read |
| `inventory_manager` | products.read/write, inventory.read/adjust, orders.read, shipping.read, reports.read |
| `marketing_manager` | discounts.\*, marketing.\*, content.\*, reviews.moderate, products.read, customers.read, reports.read |

The full list of permissions with descriptions is `PERMISSION_CATALOG` in
`packages/contracts/src/access-control.ts`, and is served by `GET /api/permissions`.

## API

All paths are prefixed with `/api`. Swagger UI: `/docs`, served only when `API_DOCS_ENABLED` (default: off in production, on elsewhere).

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/auth/login` | public, throttled | body `{email, password}` → `{accessToken, tokenType, expiresIn, user}` + cookies |
| POST | `/auth/refresh` | refresh cookie + `x-csrf-token` | rotates; 401 clears cookies |
| POST | `/auth/logout` | refresh cookie + `x-csrf-token` | 204, idempotent |
| POST | `/auth/logout-all` | Bearer | revokes every session of the caller |
| GET | `/auth/me` | Bearer | profile + `permissions` + `sessionId` |
| PATCH | `/auth/change-password` | Bearer | `{currentPassword, newPassword}`; keeps this session, revokes the others |
| GET | `/sessions` | Bearer | caller's active sessions |
| DELETE | `/sessions/:id` | Bearer | revoke one of the caller's sessions |
| POST | `/users` | `users.write` | `{email, fullName, roleId, password, phone?, locale?}` |
| GET | `/users` | `users.read` | `?page&pageSize(≤100)&search&roleId&isActive` → `{items, meta}` |
| GET | `/users/:id` | `users.read` | |
| PATCH | `/users/:id` | `users.write` | e-mail change revokes the user's sessions |
| PATCH | `/users/:id/status` | `users.manage_status` | `{isActive}`; deactivation revokes sessions |
| PATCH | `/users/:id/role` | `users.assign_role` | `{roleId}` |
| PATCH | `/users/:id/password` | `users.reset_password` | `{newPassword}`; revokes target's sessions |
| DELETE | `/users/:id/sessions` | `sessions.manage` | sign a user out everywhere |
| DELETE | `/users/:id` | `users.delete` | soft delete (`deleted_at`), revokes sessions |
| GET | `/roles`, `/roles/:id` | `roles.read` | permissions + active user count |
| PATCH | `/roles/:id/permissions` | `roles.manage` | `{grant?: [], revoke?: []}` |
| GET | `/permissions` | `roles.read` | catalog with descriptions |

Errors use Nest's standard shape; business errors add a `code`
(`password_policy`, `email_taken`, `last_active_owner`, `unknown_role`,
`invalid_current_password`, `password_unchanged`, `mfa_unsupported`).

## Audit trail

Written to `audit_logs`, in the same transaction as the change wherever
possible. Actions: `auth.login_succeeded`, `auth.login_failed`,
`auth.login_blocked`, `auth.access_denied`, `auth.logout`, `auth.logout_all`,
`auth.refresh_reuse_detected`, `auth.password_changed`, `session.revoked`,
`user.created`, `user.updated`, `user.activated`, `user.deactivated`,
`user.role_changed`, `user.password_reset`, `user.deleted`,
`user.sessions_revoked`, `role.permissions_changed`, `user.owner_bootstrapped`.

Every row also carries `request_id` (the incoming `X-Request-Id` when it is
1–64 of `[A-Za-z0-9._-]`, otherwise a generated UUID; echoed on every
response), `user_agent` (capped at 512 characters) and `outcome`
(`success` | `failure` | `denied`). Access denials are deduplicated: one
row per user and route per minute.

No password, token, hash or secret is ever passed. As a second line of
defence, any key matching password/token/secret/hash/csrf/cookie/authorization
is replaced with `[redacted]` before insert.

**Immutability, in the database itself:**
- Row triggers reject UPDATE/DELETE (migration 0002); statement triggers
  reject TRUNCATE (migration 0003). This holds even for the table owner.
- The API connects as a least-privileged role (`APP_DB_ROLE`, default
  `nuvora_app`): DML only, no UPDATE/DELETE/TRUNCATE on `audit_logs`,
  `stock_movements`, `order_status_history`, nothing on `_prisma_migrations`,
  never superuser, not the table owner, so it cannot disable the triggers.
  Proven by `test/database.e2e-spec.ts`; the whole e2e suite runs as this role.

## Database roles and deploy

| Role | Used by | Rights |
| --- | --- | --- |
| Table owner (`DATABASE_MIGRATION_URL`) | `pnpm db:deploy`, the seed | DDL, everything |
| `APP_DB_ROLE` (`DATABASE_URL`) | the API at runtime | DML as above |

```bash
# Applies pending migrations as the owner, then (re)applies the app role's
# grants. Idempotent; run after every release. Never resets data.
# APP_DB_PASSWORD is needed only to create the role or change its password.
DATABASE_MIGRATION_URL=postgresql://owner:…@host/nuvora APP_DB_PASSWORD='…at least 24 chars…' pnpm db:deploy
# Then point the API at the app role:
DATABASE_URL=postgresql://nuvora_app:…@host/nuvora
```

- The grants always run and a failure exits non-zero: a release that
  migrated without re-granting would leave a new append-only table writable.
- Provisioning is one transaction, and refuses a role that is a superuser,
  owns objects (e.g. the migration owner), is a member of another role
  (`SET ROLE` would lift its limits), or has a reserved name (`postgres`,
  `pg_*`).
- The password is sent as a SCRAM-SHA-256 verifier computed by the client,
  so it never appears in the server log or `pg_stat_activity`.
- Default privileges cover tables created by the role that runs
  `db:deploy`: migrations and provisioning must use the same owner.
- Append-only also holds against foreign-key actions: a hard `DELETE` of a
  user or order that has history fails (the SET NULL / CASCADE it triggers
  would rewrite history rows). Users and orders are soft-deleted by design.

Migrations are additive and reviewed before applying (`prisma migrate diff`
against a real database, then `migrate deploy`; never `migrate dev` or a
reset outside development). Each one ships with a manual `rollback.sql`.
Migration files are pinned to LF (`.gitattributes`) so Prisma's checksums
survive a Windows checkout.

## Sessions maintenance

- Every revocation records why in `sessions.revoked_reason` (`logout`,
  `logout_all`, `reuse_detected`, `expired`, `deactivated`, `deleted`,
  `user_revoked`, `password_changed`, `password_reset`, `email_changed`,
  `admin_revoked`); a refresh stamps `last_used_at`.
- A purge runs every `MAINTENANCE_INTERVAL_MINUTES` (default 60, 0 = off) on
  one instance at a time (`pg_try_advisory_xact_lock`): sessions revoked or
  expired more than `SESSION_RETENTION_DAYS` (30) ago, sign-in attempts older
  than `AUTH_ATTEMPT_RETENTION_DAYS`. The audit log keeps the history.
- User management locks the target row (`FOR NO KEY UPDATE`) and re-checks
  privileges inside the transaction, so a concurrent promotion is either seen
  or waited for. Interactive transactions have explicit timeouts.

## Seed and bootstrap

```bash
pnpm --filter @nuvora/contracts build && pnpm --filter @nuvora/validation build
OWNER_EMAIL=owner@myshop.dz OWNER_FULL_NAME="Store Owner" OWNER_PASSWORD='…' pnpm prisma:seed
```

- Idempotent. Creates missing permissions and system roles. New roles get
  their default permissions; existing roles keep their configuration and only
  receive permissions introduced by that run. Nothing is ever revoked.
- The owner is created only if no owner exists, and never overwrites an
  existing account (a taken e-mail is reported, not promoted). The password
  must satisfy the policy. In production, a missing owner with no `OWNER_*`
  variables fails the seed.
- Remove `OWNER_PASSWORD` from the environment after the first sign-in, then
  change the password through `/auth/change-password`.

## Tests

```bash
pnpm --filter @nuvora/api test        # unit: policy, guard, codec, hasher, redaction
pnpm --filter @nuvora/api test:e2e    # HTTP + real PostgreSQL
```

e2e tests use `DATABASE_URL_TEST`, or `DATABASE_URL` with `_test` appended,
refuse any database whose name does not end in `_test`, apply migrations and
provision the role `nuvora_app_test` (created on the local cluster) as
`db:deploy` does. The API under test connects as that role; the harness
keeps an owner connection to truncate the identity tables between tests.

## Customer accounts (storefront)

A second, fully separate audience. Nothing is shared with staff except the
primitives (Argon2id, HMAC refresh secrets, the reserve-then-count lockout).

| | Staff | Customer |
| --- | --- | --- |
| Accounts / sessions | `users` / `sessions` | `customer_accounts` / `customer_sessions` |
| Access JWT audience | `JWT_AUDIENCE` | `CUSTOMER_JWT_AUDIENCE` (must differ), `typ=customer_access` |
| Refresh / CSRF cookies | `nv_rt` on `/api/auth`, `nv_csrf` | `nv_crt` on `/api/customer/auth`, `nv_ccsrf` |
| Route marker | `@RequirePermissions` / `@Authenticated` | `@CustomerAuthenticated()` |

- Each guard ignores the other audience's routes; each verifier rejects the
  other audience's tokens. Customer sessions: 30-day rolling, 180-day cap.
- **Sign-up** answers 202 "check your e-mail" for every address. The sign-up
  data (hashed password, name, phone, language, consent) travels with its own
  single-use link (`account_tokens.pending_registration`) and is applied only
  when that link is used: a later sign-up supersedes the earlier link, so
  whoever registered an address first cannot keep it. The owner of an
  existing account receives "someone tried to register" instead.
- **Sign-in** is refused (403 `email_not_verified`) until the address is
  verified, said only after a correct password. Same lockout as staff, keyed
  `customer:` + SHA-256(e-mail); no "known client" exemption.
- **Links**: verification 24 h, reset 30 min, e-mail change 24 h; single use;
  a newer link supersedes older ones; at most 3 mails per address per hour.
- **Reset** also verifies an unverified address and ends every session.
- **Deletion** (password, or a sign-in within 5 minutes for Google-only
  accounts) anonymises the row, ends sessions, removes addresses, links and
  the Google identity, withdraws consent and frees the address.
- **Consent**: `account_consents` is append-only (row and TRUNCATE triggers,
  no UPDATE/DELETE grant) and written only once the address is verified.
  One-click unsubscribe is a POST with an HMAC link (mail scanners open GETs).
- Unverified accounts are deleted after 7 days by the maintenance job.
- Customer e-mail addresses never enter `audit_logs` (account ids only).

### Google sign-in (customers only)

OIDC authorization code + PKCE, `state` and `nonce`, through openid-client
with Google's endpoints configured statically. The verifier, state and nonce
travel in `nv_gflow`: HMAC-signed, HttpOnly, SameSite=Lax (it must survive the
redirect back from Google), path `/api/customer/auth/google`, 10 minutes,
cleared on callback. Identities are matched by Google `sub`, never by e-mail;
`email_verified` is required. A new Google account links to the verified
account with the same address (owner notified), takes over an unverified one
(password removed, sessions ended), or creates a verified, password-less
account that must accept the terms on a welcome screen (every other customer
route answers 403 `onboarding_required` until then). Without
`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` the routes answer 404.

## Staff password recovery

- **Owner by e-mail**: "Forgot your password?" on the login page
  (`/staff/forgot-password`, outside the back-office gate). Every address gets
  the same answer; a 30-minute single-use link goes only to an active owner
  without TOTP (3 per hour). Using it re-checks the account, applies the
  policy, ends every owner session, notifies and is audited. The owner's
  mailbox becomes the key to the store: protect it with its own two-step
  verification.
- **Owner from the server** (mailbox lost): `pnpm owner:reset-password --email
  <owner>` with the owner database connection. The password is asked twice
  without echo, never as an argument; sessions end; a system audit row is
  written. Anything but a live owner is refused.
- **Other staff** ask the owner, who resets their password in the back office.

## Known limits and future work

- **TOTP / MFA**: `users.totp_secret` / `totp_enabled` exist but no enrolment
  or verification flow does. Sign-in **fails closed** (403 `mfa_unsupported`)
  for accounts with `totp_enabled = true`.
- **Staff password recovery** is owner-only (see "Staff password recovery");
  other staff ask the owner. A forced password change after an admin reset
  (`must_change_password`) does not exist yet.
- **Owner recovery by phone** (SMS code) needs an SMS provider: later.
- **Guest orders** are not linked to customer accounts: that needs the phone
  verified by SMS (later). `orders.customer_account_id` only records orders
  placed while signed in.
- **Wilayas and communes** reference tables are empty until official data is
  imported; the address book shows "unavailable" until then.
- **Re-using a deleted user's e-mail**: `users.email` is globally unique, so a
  soft-deleted account keeps its address. A restore endpoint or a partial
  unique index (`WHERE deleted_at IS NULL`) would be needed.
- **Throttler storage** is in memory: per instance. Use a Redis store when the
  API runs on several instances.
- **Custom roles** (create/delete) are not exposed; only the five system roles
  are seeded and their permissions are editable.
