# Phase 2 — Customer Accounts, E-mail Service, Google Sign-in — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customers can register (e-mail or Google), verify, sign in and manage their account; staff can sign in with a linked Google account and reset their password by e-mail; all mail goes through a provider-independent e-mail service (Brevo in production).

**Architecture:** Customers are a second, fully separate auth audience (own tables, tokens, cookies, route marker) built on the same primitives as staff (Argon2id, session-bound JWT, rotating refresh cookie, CSRF double submit, reserve-then-count lockout). E-mail is `EmailService` → outbox (`notification_messages`) → dispatcher → `EmailTransport` port (Log / Brevo). Google is OIDC code + PKCE behind a `GoogleOidc` port, with a fake implementation for tests.

**Tech Stack:** NestJS 12 (ESM), Prisma 6.19 / PostgreSQL 18, Vitest + supertest, Next.js 16 / React 19 / TanStack Query / RHF + Zod 4, `openid-client` v6 (Google adapter only), Brevo HTTP API via `fetch`.

**Spec:** `docs/superpowers/specs/2026-11-25-phase-2-customer-accounts-design.md`

## Global Constraints

- Single store: no `storeId`, no tenancy.
- TypeScript only. Repo rules enforced by hook: no magic numbers (named consts), regexes commented with match/reject examples + regex101 link, no nested ternaries, no raw loops, no `.then`, no `switch`.
- Migrations: additive, one concern each, hand-written from `prisma migrate diff`, each with `rollback.sql`, applied with `migrate deploy` (test DB via the e2e global setup, then dev). Dev data preserved. After each migration: `provisionAppRole` grants apply (global setup does it for tests).
- Every route declares exactly one of `@Public`, `@RequirePermissions`, `@Authenticated`, `@CustomerAuthenticated` (fail closed; `route-access.spec.ts`).
- Interactive transactions carry an explicit timeout (`TRANSACTION_OPTIONS`, 10 s).
- Anti-enumeration: public endpoints that take an e-mail answer identically whether it exists or not.
- Customer e-mail addresses never written to `audit_logs`; audit by account id.
- Values pinned by the spec: verification link 24 h; reset link 30 min; tokens single-use; unverified accounts deleted after 7 days; at most 3 verification/reset mails per address per hour; customer refresh cookie `nv_crt` path `/api/customer/auth`, CSRF cookie `nv_ccsrf`; staff unchanged (`nv_rt` `/api/auth`, `nv_csrf`).
- New env (validated in `env.config.ts`, documented in `.env.example`): `EMAIL_TRANSPORT` (`log` | `brevo`; production refuses `log`), `EMAIL_FROM`, `BREVO_API_KEY` (required when `brevo`), `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (Google routes return 404 when unset), `GOOGLE_STAFF_ALLOWED_DOMAINS` (comma list, optional), `CUSTOMER_JWT_AUDIENCE` (default `nuvora-customer`), `CUSTOMER_REFRESH_TTL_DAYS` (30), `EMAIL_DISPATCH_INTERVAL_SECONDS` (10; tests 0).
- Web: ar / fr / en with RTL everywhere, e-mails included. No invented endpoints in the web app: it calls only what Parts A–E add.

## Review Focus

1. E-mail casing and spaces (`"  Ali@Gmail.COM "`) — must resolve to the same account in register, sign-in, reset and Google matching. Test in Task 7.
2. A reset/verification link clicked twice, or an older link after a newer one was sent — second use and superseded link refused. Test in Task 3.
3. Google callback with a missing, altered or replayed `state` — refused, no session, no account created. Test in Task 12.
4. Brevo down or rejecting at sign-up time — registration still answers 202, the mail is retried, then marked dead after the last attempt. Test in Task 2.
5. Unknown or unsupported locale on an account (`"de"`) — e-mail falls back to Arabic, `dir="rtl"` only for Arabic. Test in Task 2.

---

## Part A — E-mail service

### Task 1: Transport port, Log and Brevo transports, configuration

**Files:**
- Create: `apps/api/src/modules/email/email-transport.ts`, `log-email.transport.ts`, `brevo-email.transport.ts`, `email.module.ts`
- Modify: `apps/api/src/config/env.config.ts`, `.env.example`
- Test: `apps/api/src/modules/email/brevo-email.transport.spec.ts`, `apps/api/src/config/env.config.spec.ts` (add cases)

**Interfaces:**
- Produces:
  ```ts
  export type OutgoingEmail = { to: string; subject: string; html: string; text: string; tags: readonly string[] };
  export type SentEmail = { providerMessageId: string | null };
  export abstract class EmailTransport { abstract readonly name: 'log' | 'brevo' | 'memory'; abstract send(email: OutgoingEmail): Promise<SentEmail> }
  export class EmailDeliveryError extends Error { constructor(message: string, readonly retryable: boolean, options?: ErrorOptions) }
  ```
  `EmailModule` provides `EmailTransport` from `EMAIL_TRANSPORT`.

- [ ] **Step 1: Failing tests** — `brevo-email.transport.spec.ts` with a stubbed `fetch`:
  - `posts to https://api.brevo.com/v3/smtp/email with the api-key header and sender parsed from EMAIL_FROM` → body `{ sender: { name: 'NUVORA', email: 'no-reply@example.test' }, to: [{ email }], subject, htmlContent, textContent, tags }`.
  - `returns Brevo's messageId` → `{ providerMessageId: '<abc@smtp-relay.mailin.fr>' }`.
  - `throws a retryable EmailDeliveryError on 429 and 5xx, a non-retryable one on 400/401`.
  - `never includes the api key in the error message`.
  - env spec: `refuses EMAIL_TRANSPORT=log when NODE_ENV=production`; `requires BREVO_API_KEY when EMAIL_TRANSPORT=brevo`.
- [ ] **Step 2: Run** `cd apps/api && npx vitest run src/modules/email src/config` → FAIL (modules missing).
- [ ] **Step 3: Implement** the port, `LogEmailTransport` (logs recipient, subject and tags — never the body, which may carry a token) and `BrevoEmailTransport` (plain `fetch`, 10 s `AbortSignal.timeout`, network errors retryable). Add env vars to `env.config.ts` and `.env.example`.
- [ ] **Step 4: Run** the same command → PASS; `npx tsc --noEmit` → 0.
- [ ] **Step 5: Commit** `feat(email): transport port with log and Brevo transports`.

### Task 2: Templates, EmailService, outbox and dispatcher

**Files:**
- Create: `apps/api/src/modules/email/templates/` (`layout.ts`, `messages.ts` with ar/fr/en copy, `render.ts`), `email.service.ts`, `email-dispatcher.service.ts`
- Modify: `email.module.ts`, `app.module.ts`
- Test: `apps/api/src/modules/email/templates/render.spec.ts`, `apps/api/test/email.e2e-spec.ts`, `apps/api/test/support/memory-email.transport.ts`, `apps/api/test/support/harness.ts` (`createTestApp` overrides `EmailTransport` with `MemoryEmailTransport`, exposed as `ctx.mail`)

**Interfaces:**
- Consumes: Task 1 `EmailTransport`, `EmailDeliveryError`.
- Produces:
  ```ts
  export type EmailLocale = 'ar' | 'fr' | 'en';
  export type SecurityNotice = 'password_changed' | 'password_reset' | 'email_changed' | 'google_linked' | 'google_unlinked' | 'registration_attempt' | 'account_deleted';
  export type AccountNotice = 'welcome';
  export type Recipient = { email: string; locale: string; customerId?: string | null };
  class EmailService {
    sendVerification(to: Recipient, link: string): Promise<void>;
    sendPasswordReset(to: Recipient, link: string): Promise<void>;
    sendSecurityNotice(to: Recipient, notice: SecurityNotice): Promise<void>;
    sendAccountNotice(to: Recipient, notice: AccountNotice): Promise<void>;
  }
  class EmailDispatcherService { dispatchDue(now: Date): Promise<{ sent: number; failed: number; dead: number }> }
  export const resolveEmailLocale: (locale: string) => EmailLocale; // unknown → 'ar'
  ```
  `send*` only enqueue (one `notification_messages` row, `channel='email'`, `category` `security` for verification/reset/notices, `transactional` for account notices); they never call the transport.
  `MemoryEmailTransport` (test support): `sent: OutgoingEmail[]`, `failNext(n, retryable)`, `linkIn(email): string` (first link in the text body).

- [ ] **Step 1: Failing tests.**
  - `render.spec.ts`: `renders Arabic with dir="rtl" and lang="ar"`; `renders French and English with dir="ltr"`; `falls back to Arabic for an unknown locale ("de")` (Review Focus 5); `escapes HTML in interpolated values`; `text part contains the link`.
  - `email.e2e-spec.ts`: `queues without sending`; `dispatchDue sends due messages and stamps sent_at and provider_message_id`; `blanks the body of a message that carried a link once sent` (`rendered_body = ''`); `retries a retryable failure with backoff (next_attempt_at in the future, attempt_count 1)`; `marks dead after 5 attempts and stops`; `marks dead immediately on a non-retryable failure`; `a queued verification survives a provider outage and is delivered on the next round` (Review Focus 4).
- [ ] **Step 2: Run** `npx vitest run src/modules/email` and `npx vitest run --config ./vitest.config.e2e.ts test/email.e2e-spec.ts` → FAIL.
- [ ] **Step 3: Implement.** Templates in code (no DB templates). Backoff 1, 5, 15, 60 min; `MAX_EMAIL_ATTEMPTS = 5`. Dispatcher claims due rows with `status in ('queued')` and `next_attempt_at <= now` using `FOR UPDATE SKIP LOCKED` (batch 50), runs on an interval from `EMAIL_DISPATCH_INTERVAL_SECONDS` (0 disables; `unref()`), same shape as `MaintenanceService`.
- [ ] **Step 4: Run** both commands → PASS; full unit suite green.
- [ ] **Step 5: Commit** `feat(email): templated e-mail service with outbox and dispatcher`.

## Part B — Account tokens and staff password reset

### Task 3: `account_tokens` table and service

**Files:**
- Create: migration `0007_account_tokens/{migration.sql,rollback.sql}`; `apps/api/src/modules/account-tokens/{account-tokens.service.ts,account-tokens.module.ts}`
- Modify: `schema.prisma` (model `AccountToken`; relations on `User`; `CustomerAccount` relation added in Task 5)
- Test: `apps/api/test/account-tokens.e2e-spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type TokenPurpose = 'verify_email' | 'reset_password' | 'change_email';
  export type TokenSubject = { userId: string } | { customerAccountId: string };
  class AccountTokensService {
    issue(subject: TokenSubject, purpose: TokenPurpose, ttlMs: number, payload?: { newEmail: string }, tx?: Writer): Promise<string>; // raw token; supersedes earlier unused tokens of same subject+purpose
    consume(raw: string, purpose: TokenPurpose, tx: Writer): Promise<{ subject: TokenSubject; payload: { newEmail?: string } } | null>; // null = unknown, used, expired, superseded or other purpose
    recentIssuedCount(subject: TokenSubject, purpose: TokenPurpose, since: Date): Promise<number>;
  }
  ```
  Columns: `id`, `purpose` (CHECK), `user_id` (nullable FK) with CHECK `user_id IS NOT NULL` in 0007; Task 5's migration 0009 adds `customer_account_id` and replaces the CHECK with "exactly one of the two", `token_hash` (unique, SHA-256 hex), `new_email` (nullable), `expires_at`, `used_at`, `created_at`, `updated_at`; indexes on each subject FK + purpose.

- [ ] **Step 1: Failing tests:** `consumes a token once` (second `consume` → null); `refuses an expired token`; `refuses a token of another purpose`; `a newer token supersedes the older one` (Review Focus 2); `stores only the hash` (raw token not found in any column).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (32 random bytes, base64url). **Step 4: Run** → PASS. **Step 5: Commit** `feat(auth): single-use account tokens`.

### Task 4: Staff forgot / reset password by e-mail

**Files:**
- Modify: `apps/api/src/modules/auth/{auth.controller.ts,auth.service.ts,dto/auth.dto.ts}`, `sessions.service.ts` (`RevocationReason` already has `password_reset`), `packages/contracts/src/auth.ts`
- Test: `apps/api/test/staff-password-reset.e2e-spec.ts`

**Interfaces:**
- Routes (both `@Public`, `@AuthRateLimited`): `POST /api/auth/password/forgot {email}` → 202 always; `POST /api/auth/password/reset {token, newPassword}` → 204, or 400 `invalid_or_expired_token`.
- Link: `${PUBLIC_WEB_URL}/{locale}/admin/reset-password?token=…`.

- [ ] **Step 1: Failing tests:** `answers 202 for unknown and known e-mails alike, and only mails the known one`; `mails at most 3 links per address per hour`; `does not mail an inactive, deleted or TOTP-enabled account`; `reset sets the password, revokes every session with reason password_reset and sends a password_reset notice`; `the link works once`; `the new password must pass the password policy`; `audited as auth.password_reset_requested / auth.password_reset` (add both to `AUDIT_ACTIONS` + `OUTCOME_OF`).
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS.
- [ ] **Step 5: Commit** `feat(auth): staff password reset by e-mail`.

## Part C — Customer accounts API

### Task 5: Customer schema

**Files:**
- Create: migrations `0008_customer_accounts` (customer_accounts with partial unique index on `email WHERE deleted_at IS NULL`; customer_sessions; account_addresses; account_consents), `0009_account_tokens_customer` (adds `customer_account_id` + FK + widened CHECK), `0010_orders_customer_account` (nullable `customer_account_id` + FK `NOT VALID` then `VALIDATE` + index). Each with `rollback.sql`.
- Modify: `schema.prisma`; `packages/database/src/provision-app-role.ts` — add `account_consents` to `APPEND_ONLY_TABLES` plus its `forbid_mutation` row triggers and `no_truncate` trigger in 0008.
- Test: `apps/api/test/database.e2e-spec.ts` (extend)

**Interfaces:** Prisma models `CustomerAccount`, `CustomerSession`, `AccountAddress`, `AccountConsent`; `Order.customerAccountId`. Column sets exactly as the spec's Data model. `customer_accounts.locale` CHECK in (ar, fr, en); `account_consents.kind` CHECK in (marketing_email, terms).

- [ ] **Step 1: Failing tests:** `two live accounts cannot share an e-mail, a deleted one frees it`; `account_consents is append-only for the app role`; `the app role can use every new table` (existing generic test covers it once tables exist — assert the new names appear).
- [ ] **Step 2–4:** run → FAIL; write migrations, `prisma generate` (stop the dev API first if the engine DLL is locked), run → PASS; apply to dev with `migrate deploy` and re-count dev rows.
- [ ] **Step 5: Commit** `feat(db): customer accounts schema`.

### Task 6: Customer audience — tokens, cookies, guard, route marker

**Files:**
- Create: `apps/api/src/modules/customer-auth/{customer-access-token.service.ts,customer-auth-cookies.ts,guards/customer-access-token.guard.ts,customer-sessions.service.ts,customer-auth.module.ts}`
- Modify: `common/auth/decorators.ts` (`CUSTOMER_AUTHENTICATED_KEY`, `CustomerAuthenticated()`), `common/auth/route-access.ts` (kind `customer`), `modules/auth/guards/access-token.guard.ts` and `permissions.guard.ts` (skip `customer` routes), `auth.module.ts` (APP_GUARD order: Throttler → AccessToken → CustomerAccessToken → Permissions), `common/security/auth-settings.ts` (customer audience + refresh TTL)
- Test: `route-access.unit.spec.ts`, `test/customer-audience.e2e-spec.ts`

**Interfaces:**
- `CustomerAccessTokenService.sign(accountId, sessionId)` / `verify(token)` — same HS256 secret and issuer, `aud = CUSTOMER_JWT_AUDIENCE`.
- `request.customer: AuthenticatedCustomer = { id, email, sessionId, onboardingComplete }`.
- `CustomerSessionsService` mirrors `SessionsService` (`create`, `rotate`, `revokeById`, `revokeAllForAccount`, `listActive`) on `customer_sessions`, same `RevocationReason` union.
- Test-only controller fixture is not allowed in the app: the e2e uses `GET /api/customer/me` from Task 8; this task ships that one route returning `request.customer`.

- [ ] **Step 1: Failing tests:** `a staff token is refused on /api/customer/me (401)`; `a customer token is refused on /api/users (401)`; `route-access treats @CustomerAuthenticated as exclusive with the other markers`; `the route walker accepts customer routes`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): separate customer audience`.

### Task 7: Register, verify, resend

**Files:**
- Create: `apps/api/src/modules/customer-auth/{customer-auth.controller.ts,customer-registration.service.ts,dto/*.ts}`; `packages/contracts/src/customer.ts`
- Test: `test/customer-registration.e2e-spec.ts`

**Interfaces:** `POST /api/customer/auth/register {email,password,fullName,phone?,locale,marketingOptIn,acceptTerms:true,termsVersion}` → 202; `POST /api/customer/auth/verify-email {token}` → 200 with a signed-in session (sets `nv_crt`/`nv_ccsrf`); `POST /api/customer/auth/verify-email/resend {email}` → 202. Link: `${PUBLIC_WEB_URL}/{locale}/account/verify?token=…`. `TERMS_VERSION` constant in contracts.

- [ ] **Step 1: Failing tests:** `register answers 202 and mails a verification link`; `same answer for a taken verified address, which receives a registration_attempt notice instead`; `re-registering an unverified address mails a new link and the new password only applies once verified, revoking older sessions`; `"  Ali@Example.COM " and "ali@example.com" are the same account` (Review Focus 1); `terms must be accepted`; `opt-in and terms are written to account_consents with source signup`; `verification signs the customer in and queues the welcome account notice`; `resend respects 3 per hour`; `phone, if given, must be a valid +213 number`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): registration and e-mail verification`.

### Task 8: Sign-in, refresh, logout, me

**Files:** `customer-auth.controller.ts`, `customer-auth.service.ts`; reuse `LoginAttemptsService` with identity key `customer:` + SHA-256(email).
**Interfaces:** `POST /api/customer/auth/login`, `/refresh`, `/logout`, `/logout-all`; `GET /api/customer/me` → `CustomerProfileResponse`.
- [ ] **Step 1: Failing tests:** `an unverified account cannot sign in (403 email_not_verified, no session)`; `lockout after 10 failures from one client, independent from a staff account with the same e-mail`; `refresh rotates and detects reuse`; `logout requires the CSRF header`; `a deactivated account is refused`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): sign-in and sessions`.

### Task 9: Password and e-mail management

**Interfaces:** `POST /api/customer/auth/password/forgot` (202), `/password/reset` (204); `PATCH /api/customer/me/password {currentPassword,newPassword}`; `POST /api/customer/me/email {newEmail,password}` (202) + `POST /api/customer/auth/email/confirm {token}`; `GET /api/customer/me/sessions`, `DELETE /api/customer/me/sessions/:id`.
- [ ] **Step 1: Failing tests:** `reset on an unverified account verifies it and revokes its sessions`; `reset revokes all sessions and sends a notice`; `change password keeps the current session, revokes the others, notifies`; `change e-mail mails the new address, notifies the old, applies only on confirmation, refuses an address in use`; `a Google-only account can set a password through forgot-password`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): password and e-mail management`.

### Task 10: Profile, addresses, consent, orders, deletion

**Files:** `apps/api/src/modules/customer-account/{customer-account.controller.ts,customer-account.service.ts,dto/*.ts}`
**Interfaces:** `PATCH /api/customer/me {fullName?,phone?,locale?}`; `GET|POST /api/customer/me/addresses`, `PATCH|DELETE /api/customer/me/addresses/:id`; `PUT /api/customer/me/consents/marketing-email {granted}`; `GET /api/customer/unsubscribe?token=` (`@Public`, one-click, HMAC token of account id) ; `GET /api/customer/me/orders` (paged, `customer_account_id = me`); `DELETE /api/customer/me {password}`.
- [ ] **Step 1: Failing tests:** `addresses are only visible to their owner (another account gets 404)`; `one default address at a time`; `wilaya/commune must exist and match`; `consent changes append to account_consents`; `unsubscribe link withdraws consent without signing in`; `orders lists only my orders and is empty for a new account`; `delete anonymises the account, revokes sessions, removes addresses and Google identity, withdraws consent, frees the e-mail, blanks its outbox recipients`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-account): profile, addresses, consent, orders, deletion`.

### Task 11: Maintenance for customers

**Files:** `maintenance.service.ts`, its e2e spec.
- [ ] **Step 1: Failing tests:** `deletes unverified accounts older than 7 days, keeps younger ones`; `purges customer sessions like staff sessions`; `deletes used or expired account tokens older than 1 day`; `deletes sent e-mail rows older than 30 days`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(maintenance): customer account housekeeping`.

## Part D — Google sign-in

### Task 12: Google for customers

**Files:**
- Create: migration `0011_external_identities`; `apps/api/src/modules/google/{google-oidc.ts (port),openid-google-oidc.ts (openid-client adapter),google-flow-cookie.ts,google.module.ts,customer-google.controller.ts,customer-google.service.ts}`; `test/support/fake-google-oidc.ts`
- Test: `test/customer-google.e2e-spec.ts`

**Interfaces:**
```ts
export type GoogleProfile = { sub: string; email: string; emailVerified: boolean; name: string | null; hostedDomain: string | null };
export abstract class GoogleOidc {
  abstract authorizationUrl(input: { redirectUri: string; state: string; nonce: string; codeChallenge: string }): string;
  abstract exchange(input: { redirectUri: string; code: string; codeVerifier: string; nonce: string }): Promise<GoogleProfile>; // throws on any verification failure
}
```
Flow cookie `nv_gflow`: HttpOnly, `SameSite=Lax`, path `/api`, 10 min, HMAC-signed `{state, codeVerifier, nonce, audience, intent: 'signin' | 'link', userId?, locale, exp}`; deleted on callback. Routes: `GET /api/customer/auth/google/start?locale=` → 302 Google; `GET /api/customer/auth/google/callback` → 302 to `${PUBLIC_WEB_URL}/{locale}/account` (or `/account/welcome` when onboarding is pending) with the customer cookies set; errors → 302 `/{locale}/sign-in?error=google`. `POST /api/customer/me/onboarding {acceptTerms, termsVersion, marketingOptIn}`. While `onboardingComplete=false`, the customer guard allows only `GET /api/customer/me` and the onboarding route.

- [ ] **Step 1: Failing tests (fake Google):** `creates a verified account without a password for a new sub, with onboarding pending`; `a second sign-in with the same sub reuses the account`; `links to an existing verified account with the same e-mail and sends google_linked`; `an unverified account with that e-mail becomes verified, loses its password and its sessions`; `email_verified=false is refused`; `missing, altered or replayed state is refused and creates nothing` (Review Focus 3); `onboarding-pending session cannot reach /api/customer/me/addresses`; `Google routes 404 when GOOGLE_CLIENT_ID is unset`.
- [ ] **Step 2–4.** Unit-test `openid-google-oidc.ts` only for URL parameters (scope `openid email profile`, `code_challenge_method=S256`, `prompt=select_account`). **Step 5: Commit** `feat(google): customer sign-in with Google`.

### Task 13: Google for staff

**Files:** `apps/api/src/modules/google/staff-google.controller.ts`, `staff-google.service.ts`; test `test/staff-google.e2e-spec.ts`.
**Interfaces:** `POST /api/auth/google/link/start {password}` (`@Authenticated`) → `{ url }`; `GET /api/auth/google/start?locale=`; `GET /api/auth/google/callback` → 302 `/{locale}/admin` with staff cookies, or `/{locale}/login?error=google`; `DELETE /api/auth/google/link` (`@Authenticated`, password required). Audit actions `auth.google_linked`, `auth.google_unlinked`, `auth.google_login_succeeded`, `auth.google_login_refused`.
- [ ] **Step 1: Failing tests:** `an unknown sub never creates or reaches a staff account`; `linking requires the current password and a Google e-mail equal to the staff e-mail`; `after linking, Google sign-in yields a session with the same role and permissions`; `a domain outside GOOGLE_STAFF_ALLOWED_DOMAINS is refused`; `a TOTP-enabled or deactivated account is refused`; `the same Google account can be linked as staff and as customer independently`; `unlink keeps password sign-in working`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(google): staff sign-in with a linked Google account`.

## Part E — Back office

### Task 14: Customer accounts in the back office

**Files:** `apps/api/src/modules/customer-accounts-admin/{controller,service,dto}.ts`; test `test/customer-accounts-admin.e2e-spec.ts`.
**Interfaces:** `GET /api/customer-accounts?q=&page=` and `GET /api/customer-accounts/:id` (`customers.read`); `PATCH /api/customer-accounts/:id/status {isActive}`, `POST /:id/revoke-sessions`, `POST /:id/resend-verification` (`customers.write`). Response never includes password hash or tokens.
- [ ] **Step 1: Failing tests:** `requires customers.read to list and customers.write to change`; `search matches e-mail and name case-insensitively`; `deactivation revokes the account's sessions (reason deactivated)`; `audit rows reference the account id and never the e-mail`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(admin): customer accounts management`.

## Part F — Web app

### Task 15: Customer session client

**Files:** `packages/contracts/src/customer.ts` (finalise), `apps/web/src/features/customer-auth/{session/*,api.ts,use-customer-session.ts}`, tests next to them.
- [ ] **Step 1: Failing tests (vitest, web):** `refreshes with nv_ccsrf on boot and keeps the token in memory only`; `a 401 triggers one refresh then signs out`; `never shares state with the staff session store`.
- [ ] **Step 2–5** as above. Commit `feat(web): customer session client`.

### Task 16: Storefront auth pages

**Files:** `apps/web/src/app/[lang]/(store)/{sign-in,register,forgot-password,reset-password}/page.tsx`, `(store)/account/{verify,welcome}/page.tsx`, `features/customer-auth/components/*`, i18n dictionaries (ar/fr/en).
- [ ] **Step 1: Failing tests:** form schemas (`zod`) reject a missing terms checkbox, a weak password, an invalid +213 phone; the Google button points to `${apiUrl}/api/customer/auth/google/start?locale=<lang>`; error `?error=google` shows the localized message.
- [ ] **Step 2–4.** Then check in the browser (ar RTL, fr, en; light and dark): register → mail in API log → verify → signed in. **Step 5: Commit** `feat(web): storefront sign-in and registration`.

### Task 17: Storefront account area

**Files:** `apps/web/src/app/[lang]/(store)/account/{page,addresses,orders,security}/page.tsx`, components; header account menu.
- [ ] **Step 1: Failing tests:** address form validation; orders empty state copy; consent toggle calls `PUT …/consents/marketing-email`; delete account requires typing the password.
- [ ] **Step 2–4** + browser check. **Step 5: Commit** `feat(web): customer account area`.

### Task 18: Back-office additions

**Files:** `apps/web/src/app/[lang]/admin/{customer-accounts,customer-accounts/[id]}/page.tsx`, `(auth)/login` (Google button + "forgot password"), `admin/reset-password`, `admin/account` (Google link card).
- [ ] **Step 1: Failing tests:** nav item visible only with `customers.read`; status action hidden without `customers.write`; link card asks for the password before redirecting.
- [ ] **Step 2–4** + browser check. **Step 5: Commit** `feat(web): back-office Google, password reset and customer accounts`.

### Task 19: Documentation and final verification

**Files:** `docs/architecture/AUTH.md` (customer audience, Google, e-mail, staff reset replaces "out of band only"), `docs/architecture/EMAIL.md` (new: transports, outbox, Brevo setup with SPF/DKIM/DMARC), `.env.example`.
- [ ] **Step 1:** Full verification: `apps/api`: `npx tsc --noEmit`, `npx oxlint`, `npx vitest run`, `npx vitest run --config ./vitest.config.e2e.ts`, `npx nest build`; `packages/database`: build + tsc; `apps/web`: `npx tsc --noEmit`, `npx vitest run`, `npx next build`. All green, counts recorded.
- [ ] **Step 2:** Dev DB: migrations applied, row counts of pre-existing tables unchanged.
- [ ] **Step 3:** Independent code review of the phase range (superpowers:requesting-code-review); fix Critical/Important with tests.
- [ ] **Step 4: Commit** `docs: phase 2 architecture and setup`. No merge, no push.
