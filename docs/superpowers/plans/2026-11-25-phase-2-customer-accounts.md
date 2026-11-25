# Phase 2 — Customer Accounts, E-mail Service, Google Sign-in — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customers can register (e-mail or Google), verify, sign in and manage their account; staff can support customer accounts from the back office; the owner can recover a lost password by e-mail (server command as last resort); all mail goes through a provider-independent e-mail service (Brevo in production).

**Architecture:** Customers are a second, fully separate auth audience (own tables, tokens, cookies, route marker) built on the same primitives as staff (Argon2id, session-bound JWT, rotating refresh cookie, CSRF double submit, reserve-then-count lockout). E-mail is `EmailService` → outbox (`notification_messages`) → dispatcher → `EmailTransport` port (Log / Brevo). Google (customers only) is OIDC code + PKCE behind a `GoogleOidc` port, with a fake implementation for tests. Staff authentication is unchanged.

**Tech Stack:** NestJS 12 (ESM), Prisma 6.19 / PostgreSQL 18, Vitest + supertest, Next.js 16 / React 19 / TanStack Query / RHF + Zod 4, `openid-client` v6 (Google adapter only), Brevo HTTP API via `fetch`.

**Spec:** `docs/superpowers/specs/2026-11-25-phase-2-customer-accounts-design.md`

## Global Constraints

- Single store: no `storeId`, no tenancy.
- Staff auth unchanged except owner recovery: no staff Google; only the owner can reset their own password by e-mail.
- TypeScript only. Repo rules enforced by hook: no magic numbers (named consts), regexes commented with match/reject examples + regex101 link, no nested ternaries, no raw loops, no `.then`, no `switch`.
- Migrations: additive, one concern each, hand-written from `prisma migrate diff`, each with `rollback.sql`, applied with `migrate deploy` (test DB via the e2e global setup, then dev). Dev data preserved and re-counted after each.
- Every route declares exactly one of `@Public`, `@RequirePermissions`, `@Authenticated`, `@CustomerAuthenticated` (fail closed; `route-access.spec.ts`).
- Interactive transactions carry an explicit timeout (`TRANSACTION_OPTIONS`, 10 s).
- Anti-enumeration: public endpoints that take an e-mail answer identically whether it exists or not.
- Customer e-mail addresses never written to `audit_logs`; audit by account id.
- Values pinned by the spec: verification link 24 h; reset link 30 min; tokens single-use; unverified accounts deleted after 7 days; at most 3 verification/reset mails per address per hour; customer refresh cookie `nv_crt` path `/api/customer/auth`, CSRF cookie `nv_ccsrf`; staff cookies unchanged (`nv_rt` `/api/auth`, `nv_csrf`).
- New env (validated in `env.config.ts`, documented in `.env.example`): `EMAIL_TRANSPORT` (`log` | `brevo`; production refuses `log`), `EMAIL_FROM`, `BREVO_API_KEY` (required when `brevo`), `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (Google routes return 404 when unset), `CUSTOMER_JWT_AUDIENCE` (default `nuvora-customer`), `CUSTOMER_REFRESH_TTL_DAYS` (30), `EMAIL_DISPATCH_INTERVAL_SECONDS` (10; tests 0).
- Web: ar / fr / en with RTL everywhere, e-mails included. The web app calls only endpoints this plan adds or that already exist.

## Review Focus

1. E-mail casing and spaces (`"  Ali@Gmail.COM "`) — the same account in register, sign-in, reset and Google matching. Test in Task 6.
2. A reset/verification link clicked twice, or an older link after a newer one was sent — refused. Test in Task 4.
3. Google callback with a missing, altered or replayed `state` — refused, no session, no account created. Test in Task 11.
4. Brevo down or rejecting at sign-up time — registration still answers 202, the mail is retried, then marked dead after the last attempt. Test in Task 2.
5. Unknown or unsupported locale (`"de"`) — e-mail falls back to Arabic; `dir="rtl"` only for Arabic. Test in Task 2.

---

## Part A — E-mail service

### Task 1: Transport port, Log and Brevo transports, configuration

**Files:**
- Create: `apps/api/src/modules/email/{email-transport.ts,log-email.transport.ts,brevo-email.transport.ts,email.module.ts}`
- Modify: `apps/api/src/config/env.config.ts`, `.env.example`
- Test: `apps/api/src/modules/email/brevo-email.transport.spec.ts`, env config spec (add cases)

**Interfaces — produces:**
```ts
export type OutgoingEmail = { to: string; subject: string; html: string; text: string; tags: readonly string[] };
export type SentEmail = { providerMessageId: string | null };
export abstract class EmailTransport { abstract readonly name: 'log' | 'brevo' | 'memory'; abstract send(email: OutgoingEmail): Promise<SentEmail> }
export class EmailDeliveryError extends Error { constructor(message: string, readonly retryable: boolean, options?: ErrorOptions) }
```
`EmailModule` provides `EmailTransport` from `EMAIL_TRANSPORT`.

- [ ] **Step 1: Failing tests** (stubbed `fetch`):
  - `posts to https://api.brevo.com/v3/smtp/email with the api-key header and the sender parsed from EMAIL_FROM` → body `{ sender: { name: 'NUVORA', email: 'no-reply@example.test' }, to: [{ email }], subject, htmlContent, textContent, tags }`.
  - `returns Brevo's messageId`.
  - `throws a retryable EmailDeliveryError on 429, 5xx and network errors; a non-retryable one on 400/401`.
  - `never puts the api key in an error message`.
  - env: `refuses EMAIL_TRANSPORT=log in production`; `requires BREVO_API_KEY when EMAIL_TRANSPORT=brevo`.
- [ ] **Step 2: Run** `cd apps/api && npx vitest run src/modules/email src/config` → FAIL (modules missing).
- [ ] **Step 3: Implement.** `LogEmailTransport` logs recipient, subject and tags, never the body (it may carry a token). Brevo: plain `fetch`, `AbortSignal.timeout(10_000)`.
- [ ] **Step 4: Run** → PASS; `npx tsc --noEmit` → 0.
- [ ] **Step 5: Commit** `feat(email): transport port with log and Brevo transports`.

### Task 2: Templates, EmailService, outbox and dispatcher

**Files:**
- Create: `apps/api/src/modules/email/templates/{layout.ts,messages.ts,render.ts}`, `email.service.ts`, `email-dispatcher.service.ts`; `apps/api/test/support/memory-email.transport.ts`
- Modify: `email.module.ts`, `app.module.ts`, `test/support/harness.ts` (`createTestApp` overrides `EmailTransport` with `MemoryEmailTransport`, exposed as `ctx.mail`)
- Test: `apps/api/src/modules/email/templates/render.spec.ts`, `apps/api/test/email.e2e-spec.ts`

**Interfaces — consumes** Task 1. **Produces:**
```ts
export type EmailLocale = 'ar' | 'fr' | 'en';
export type SecurityNotice = 'password_changed' | 'password_reset' | 'email_changed' | 'google_linked' | 'registration_attempt' | 'account_deleted';
export type AccountNotice = 'welcome';
export type Recipient = { email: string; locale: string };
class EmailService {
  sendVerification(to: Recipient, link: string): Promise<void>;
  sendPasswordReset(to: Recipient, link: string): Promise<void>;
  sendSecurityNotice(to: Recipient, notice: SecurityNotice): Promise<void>;
  sendAccountNotice(to: Recipient, notice: AccountNotice): Promise<void>;
}
class EmailDispatcherService { dispatchDue(now: Date): Promise<{ sent: number; retried: number; dead: number }> }
export const resolveEmailLocale: (locale: string) => EmailLocale; // unknown → 'ar'
```
`send*` only enqueue one `notification_messages` row (`channel='email'`; `category` `security` for verification/reset/notices, `transactional` for account notices); they never call the transport. `MemoryEmailTransport`: `sent: OutgoingEmail[]`, `failNext(count, retryable)`, `linkIn(email): string`.

- [ ] **Step 1: Failing tests.**
  - `render.spec.ts`: `Arabic has dir="rtl" lang="ar"`; `French and English have dir="ltr"`; `unknown locale "de" falls back to Arabic` (RF 5); `interpolated values are HTML-escaped`; `the text part contains the link`.
  - `email.e2e-spec.ts`: `queues without sending`; `dispatchDue sends due rows and stamps sent_at and provider_message_id`; `blanks the body of a sent message that carried a link`; `a retryable failure is retried later (attempt_count 1, next_attempt_at in the future)`; `dead after 5 attempts`; `dead at once on a non-retryable failure`; `a verification queued during a provider outage is delivered on the next round` (RF 4).
- [ ] **Step 2: Run** `npx vitest run src/modules/email` and `npx vitest run --config ./vitest.config.e2e.ts test/email.e2e-spec.ts` → FAIL.
- [ ] **Step 3: Implement.** Backoff 1, 5, 15, 60 min; `MAX_EMAIL_ATTEMPTS = 5`. The dispatcher claims due rows (`status='queued' AND next_attempt_at <= now`) with `FOR UPDATE SKIP LOCKED`, batch 50, on an interval from `EMAIL_DISPATCH_INTERVAL_SECONDS` (0 disables; `unref()`), shaped like `MaintenanceService`.
- [ ] **Step 4: Run** → PASS; full unit suite green.
- [ ] **Step 5: Commit** `feat(email): templated e-mail service with outbox and dispatcher`.

## Part B — Customer accounts API

### Task 3: Customer schema

**Files:**
- Create migrations, each with `rollback.sql`: `0007_customer_accounts` (`customer_accounts` with partial unique index on `email WHERE deleted_at IS NULL`, locale CHECK in ar/fr/en; `customer_sessions`; `account_addresses`; `account_consents` with kind CHECK in marketing_email/terms and the `forbid_mutation` row triggers + `no_truncate` trigger), `0008_account_tokens` (purpose CHECK, `token_hash` unique, nullable FKs `customer_account_id` and `user_id` with CHECK exactly one, `new_email` nullable), `0009_orders_customer_account` (nullable `customer_account_id`, FK added `NOT VALID` then `VALIDATE`, index).
- Modify: `schema.prisma`; `packages/database/src/provision-app-role.ts` (`account_consents` joins `APPEND_ONLY_TABLES`); `test/support/harness.ts` (`resetDatabase` toggles the new no-truncate trigger and truncates the new tables).
- Test: `apps/api/test/database.e2e-spec.ts` (extend)

**Interfaces:** Prisma models `CustomerAccount`, `CustomerSession`, `AccountAddress`, `AccountConsent`, `AccountToken`; `Order.customerAccountId`. Columns exactly as the spec's Data model.

- [ ] **Step 1: Failing tests:** `two live accounts cannot share an e-mail; a deleted one frees it`; `account_consents is append-only for the app role (UPDATE, DELETE, TRUNCATE refused)`; `the app role can use customer_accounts, customer_sessions, account_addresses and account_tokens`.
- [ ] **Step 2: Run** `npx vitest run --config ./vitest.config.e2e.ts test/database.e2e-spec.ts` → FAIL.
- [ ] **Step 3: Implement** the migrations; `prisma generate` (ask the user to stop `nest start --watch` if the engine DLL is locked).
- [ ] **Step 4: Run** → PASS; apply to dev with `migrate deploy`; re-count dev rows (users, audit_logs, sessions, roles unchanged).
- [ ] **Step 5: Commit** `feat(db): customer accounts schema`.

### Task 4: Account tokens service

**Files:** Create `apps/api/src/modules/account-tokens/{account-tokens.service.ts,account-tokens.module.ts}`. Test `apps/api/test/account-tokens.e2e-spec.ts`.

**Interfaces — produces:**
```ts
export type TokenPurpose = 'verify_email' | 'reset_password' | 'change_email';
export type TokenSubject = { customerAccountId: string } | { userId: string };
type Writer = Pick<Prisma.TransactionClient, 'accountToken'>;
class AccountTokensService {
  issue(subject: TokenSubject, purpose: TokenPurpose, ttlMs: number, options?: { newEmail?: string; tx?: Writer }): Promise<string>; // raw token; supersedes earlier unused tokens of the same subject + purpose
  consume(raw: string, purpose: TokenPurpose, tx: Writer): Promise<{ subject: TokenSubject; newEmail: string | null } | null>; // null: unknown, used, expired, superseded, other purpose
  recentIssuedCount(subject: TokenSubject, purpose: TokenPurpose, since: Date): Promise<number>;
}
```
- [ ] **Step 1: Failing tests:** `a token is consumed once` (second → null); `an expired token is refused`; `a token of another purpose is refused`; `a newer token supersedes the older one` (RF 2); `only the SHA-256 hash is stored`.
- [ ] **Step 2–4:** run → FAIL; implement (32 random bytes, base64url); run → PASS.
- [ ] **Step 5: Commit** `feat(customer-auth): single-use account tokens`.

### Task 5: Customer audience — tokens, cookies, guard, route marker

**Files:**
- Create: `apps/api/src/modules/customer-auth/{customer-access-token.service.ts,customer-auth-cookies.ts,guards/customer-access-token.guard.ts,customer-sessions.service.ts,customer-auth.module.ts,customer-me.controller.ts}`
- Modify: `common/auth/decorators.ts` (`CUSTOMER_AUTHENTICATED_KEY`, `CustomerAuthenticated()`), `common/auth/route-access.ts` (kind `customer`), `modules/auth/guards/{access-token.guard.ts,permissions.guard.ts}` (pass `customer` routes through), `auth.module.ts` (APP_GUARD order: Throttler → AccessToken → CustomerAccessToken → Permissions), `common/security/auth-settings.ts`
- Test: `route-access.unit.spec.ts`, `test/customer-audience.e2e-spec.ts`

**Interfaces — produces:**
- `CustomerAccessTokenService.sign(accountId, sessionId): Promise<string>` / `verify(token): Promise<CustomerAccessTokenClaims | null>` — same HS256 secret and issuer, `aud = CUSTOMER_JWT_AUDIENCE`.
- `request.customer: AuthenticatedCustomer = { id: string; email: string; sessionId: string; onboardingComplete: boolean }`.
- `CustomerSessionsService` mirrors `SessionsService` on `customer_sessions`: `create`, `rotate`, `revokeById`, `revokeAllForAccount(accountId, { exceptSessionId?, reason }, tx)`, `listActive`; same `RevocationReason` union.
- `GET /api/customer/me` (`@CustomerAuthenticated`) → `CustomerProfileResponse` (in `packages/contracts/src/customer.ts`).

- [ ] **Step 1: Failing tests:** `a staff token gets 401 on /api/customer/me`; `a customer token gets 401 on /api/users`; `@CustomerAuthenticated combined with another marker is conflicting`; `the route walker accepts customer routes`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): separate customer audience`.

### Task 6: Register, verify, resend

**Files:** Create `apps/api/src/modules/customer-auth/{customer-auth.controller.ts,customer-registration.service.ts,dto/registration.dto.ts}`; extend `packages/contracts/src/customer.ts` (`TERMS_VERSION`). Test `test/customer-registration.e2e-spec.ts`.

**Interfaces:** `POST /api/customer/auth/register {email,password,fullName,phone?,locale,marketingOptIn,acceptTerms:true,termsVersion}` → 202; `POST /api/customer/auth/verify-email {token}` → 200, signed in (sets `nv_crt`/`nv_ccsrf`), queues the welcome notice; `POST /api/customer/auth/verify-email/resend {email}` → 202. Link `${PUBLIC_WEB_URL}/{locale}/account/verify?token=…`. All `@Public` + `@AuthRateLimited`.

- [ ] **Step 1: Failing tests:** `register answers 202 and mails a verification link`; `a taken verified address gets the same answer and a registration_attempt notice instead`; `re-registering an unverified address mails a new link; the new password applies only once verified, and older sessions are revoked`; `"  Ali@Example.COM " and "ali@example.com" are one account` (RF 1); `terms must be accepted`; `opt-in and terms are recorded in account_consents with source signup`; `verification signs the customer in and queues the welcome notice`; `resend is limited to 3 per hour`; `a phone, if given, must be a valid +213 number`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): registration and e-mail verification`.

### Task 7: Sign-in, refresh, logout

**Files:** `customer-auth.controller.ts`, `customer-auth.service.ts`; reuse `LoginAttemptsService` with identity key `customer:` + SHA-256(email). Test `test/customer-sign-in.e2e-spec.ts`.

**Interfaces:** `POST /api/customer/auth/login`, `/refresh`, `/logout`, `/logout-all`.

- [ ] **Step 1: Failing tests:** `an unverified account cannot sign in (403 email_not_verified, no session)`; `lockout after 10 failures from one client, independent of a staff account with the same e-mail`; `refresh rotates and detects reuse`; `logout requires the CSRF header`; `a deactivated account is refused`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): sign-in and sessions`.

### Task 8: Password and e-mail management

**Interfaces:** `POST /api/customer/auth/password/forgot` → 202; `POST /api/customer/auth/password/reset {token,newPassword}` → 204; `PATCH /api/customer/me/password {currentPassword,newPassword}`; `POST /api/customer/me/email {newEmail,password}` → 202 and `POST /api/customer/auth/email/confirm {token}`; `GET /api/customer/me/sessions`, `DELETE /api/customer/me/sessions/:id`. Test `test/customer-credentials.e2e-spec.ts`.

- [ ] **Step 1: Failing tests:** `reset on an unverified account verifies it and revokes its sessions`; `reset revokes all sessions and sends a password_reset notice`; `change password keeps the current session, revokes the others and notifies`; `change e-mail mails the new address, notifies the old one, applies only on confirmation and refuses an address in use`; `a Google-only account can set a password through forgot-password`; `forgot answers 202 for unknown addresses and respects 3 per hour`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-auth): password and e-mail management`.

### Task 9: Profile, addresses, consent, orders, deletion

**Files:** Create `apps/api/src/modules/customer-account/{customer-account.controller.ts,customer-account.service.ts,dto/*.ts}`. Test `test/customer-account.e2e-spec.ts`.

**Interfaces:** `PATCH /api/customer/me {fullName?,phone?,locale?}`; `GET|POST /api/customer/me/addresses`, `PATCH|DELETE /api/customer/me/addresses/:id`; `PUT /api/customer/me/consents/marketing-email {granted}`; `GET /api/customer/unsubscribe?token=` (`@Public`, one-click, HMAC of the account id); `GET /api/customer/me/orders?page=` (`customer_account_id = me`); `DELETE /api/customer/me {password}` (Google-only accounts: a fresh Google sign-in within 5 minutes instead).

- [ ] **Step 1: Failing tests:** `another account gets 404 on my address`; `one default address at a time`; `the commune must belong to the wilaya`; `consent changes append to account_consents`; `the unsubscribe link withdraws consent without signing in`; `orders is empty for a new account and lists only my orders`; `delete anonymises the account, revokes sessions, removes addresses and the Google identity, withdraws consent, frees the e-mail and blanks its outbox recipients`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(customer-account): profile, addresses, consent, orders, deletion`.

### Task 10: Maintenance for customers

**Files:** `apps/api/src/modules/maintenance/maintenance.service.ts`; extend `test/sessions-maintenance.e2e-spec.ts`.

- [ ] **Step 1: Failing tests:** `deletes unverified accounts older than 7 days, keeps younger ones`; `purges ended customer sessions like staff sessions`; `deletes used or expired account tokens older than 1 day`; `deletes sent e-mail rows older than 30 days`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(maintenance): customer account housekeeping`.

## Part C — Google sign-in (customers)

### Task 11: Google for customers

**Files:**
- Create: migration `0010_customer_identities` (+ `rollback.sql`); `apps/api/src/modules/google/{google-oidc.ts,openid-google-oidc.ts,google-flow-cookie.ts,google.module.ts,customer-google.controller.ts,customer-google.service.ts}`; `test/support/fake-google-oidc.ts`
- Test: `test/customer-google.e2e-spec.ts`, `src/modules/google/openid-google-oidc.spec.ts`

**Interfaces — produces:**
```ts
export type GoogleProfile = { sub: string; email: string; emailVerified: boolean; name: string | null };
export abstract class GoogleOidc {
  abstract authorizationUrl(input: { redirectUri: string; state: string; nonce: string; codeChallenge: string }): string;
  abstract exchange(input: { redirectUri: string; code: string; codeVerifier: string; nonce: string }): Promise<GoogleProfile>; // throws on any verification failure
}
```
Flow cookie `nv_gflow`: HttpOnly, `SameSite=Lax` (it must survive the redirect back from Google), path `/api/customer/auth/google`, 10 min, HMAC-signed `{state, codeVerifier, nonce, locale, exp}`, deleted on callback. Routes: `GET /api/customer/auth/google/start?locale=` → 302 to Google; `GET /api/customer/auth/google/callback` → 302 to `${PUBLIC_WEB_URL}/{locale}/account` (or `/{locale}/account/welcome` while onboarding is pending) with the customer cookies set; any error → 302 `/{locale}/sign-in?error=google`. `POST /api/customer/me/onboarding {acceptTerms, termsVersion, marketingOptIn}`. While `onboardingComplete` is false, the customer guard allows only `GET /api/customer/me` and the onboarding route.

- [ ] **Step 1: Failing tests (fake Google):** `a new sub creates a verified account without a password, onboarding pending`; `the same sub signs into the same account`; `links to an existing verified account with the same e-mail and sends google_linked`; `an unverified account with that e-mail becomes verified, loses its password and its sessions`; `email_verified=false is refused`; `missing, altered or replayed state is refused and creates nothing` (RF 3); `an onboarding-pending session cannot reach /api/customer/me/addresses`; `Google routes 404 when GOOGLE_CLIENT_ID is unset`. Adapter unit test: `the URL carries scope "openid email profile", code_challenge_method=S256 and prompt=select_account`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(google): customer sign-in with Google`.

## Part D — Staff side

### Task 12: Owner password recovery command

**Files:** Create `packages/database/src/reset-owner-password.ts` (exported), `packages/database/scripts/owner-reset-password.ts` (CLI), scripts `owner:reset-password` in `packages/database/package.json` and the root `package.json`. Test `apps/api/test/owner-reset-password.e2e-spec.ts`.

**Interfaces — produces:** `resetOwnerPassword(owner: Pick<PrismaClient, '$transaction'>, input: { email: string; newPassword: string }): Promise<{ userId: string; revokedSessions: number }>`. The CLI reads the e-mail from `--email`, the password from a hidden interactive prompt (twice), connects with `DATABASE_MIGRATION_URL ?? DATABASE_URL`.

- [ ] **Step 1: Failing tests:** `resets an owner's password, revokes every session with reason password_reset and writes a system audit row (auth.password_reset)`; `refuses a non-owner account`; `refuses a password that fails the policy`; `refuses an unknown or deleted e-mail`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(db): owner password recovery command`.

### Task 13: Owner password reset by e-mail

**Files:** Modify `apps/api/src/modules/auth/{auth.controller.ts,auth.service.ts,dto/auth.dto.ts}`, `audit.service.ts` (actions `auth.password_reset_requested`, `auth.password_reset`). Test `test/owner-password-reset.e2e-spec.ts`.

**Interfaces:** `POST /api/auth/password/forgot {email}` → 202 always; `POST /api/auth/password/reset {token,newPassword}` → 204 or 400 `invalid_or_expired_token`. Both `@Public` + `@AuthRateLimited`. Link `${PUBLIC_WEB_URL}/{locale}/admin/reset-password?token=…`. Uses `AccountTokensService` with `{ userId }`.

- [ ] **Step 1: Failing tests:** `the owner receives a link; the answer is 202`; `an administrator, a manager, an unknown address, a deactivated or deleted owner, and a TOTP-enabled owner all get the same 202 and no e-mail`; `at most 3 links per hour`; `reset sets the password, revokes every owner session (password_reset), sends a password_reset notice and is audited`; `the link works once`; `the new password must pass the policy`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(auth): owner password reset by e-mail`.

### Task 14: Customer accounts in the back office

**Files:** Create `apps/api/src/modules/customer-accounts-admin/{customer-accounts-admin.controller.ts,customer-accounts-admin.service.ts,dto/*.ts}`. Test `test/customer-accounts-admin.e2e-spec.ts`.

**Interfaces:** `GET /api/customer-accounts?q=&page=` and `GET /api/customer-accounts/:id` (`customers.read`); `PATCH /api/customer-accounts/:id/status {isActive}`, `POST /api/customer-accounts/:id/revoke-sessions`, `POST /api/customer-accounts/:id/resend-verification` (`customers.write`). Responses never include password hashes or tokens.

- [ ] **Step 1: Failing tests:** `customers.read is required to list, customers.write to change`; `search matches e-mail and name case-insensitively`; `deactivation revokes the account's sessions (reason deactivated)`; `audit rows reference the account id, never the e-mail`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(admin): customer accounts management`.

## Part E — Web app

### Task 15: Customer session client

**Files:** finalise `packages/contracts/src/customer.ts`; create `apps/web/src/features/customer-auth/{session/*,api.ts,use-customer-session.ts}` with tests beside them.

- [ ] **Step 1: Failing tests:** `boots by refreshing with nv_ccsrf and keeps the access token in memory only`; `a 401 triggers one refresh, then signs out`; `shares no state with the staff session store`.
- [ ] **Step 2–4.** **Step 5: Commit** `feat(web): customer session client`.

### Task 16: Storefront sign-in and registration pages

**Files:** `apps/web/src/app/[lang]/(store)/{sign-in,register,forgot-password,reset-password}/page.tsx`, `(store)/account/{verify,welcome}/page.tsx`, `features/customer-auth/components/*`, ar/fr/en dictionaries.

- [ ] **Step 1: Failing tests:** Zod schemas reject a missing terms box, a weak password and an invalid +213 phone; the Google button targets `${apiUrl}/api/customer/auth/google/start?locale=<lang>`; `?error=google` shows the localized message.
- [ ] **Step 2–4**, then a browser check (ar RTL, fr, en; light and dark): register → link in the API log → verify → signed in.
- [ ] **Step 5: Commit** `feat(web): storefront sign-in and registration`.

### Task 17: Storefront account area

**Files:** `apps/web/src/app/[lang]/(store)/account/{page,addresses,orders,security}/page.tsx`, components; account menu in the store header.

- [ ] **Step 1: Failing tests:** address form validation; orders empty state; the consent toggle calls `PUT /api/customer/me/consents/marketing-email`; deletion requires the password.
- [ ] **Step 2–4** + browser check. **Step 5: Commit** `feat(web): customer account area`.

### Task 18: Back-office pages (customer accounts, owner password reset)

**Files:** `apps/web/src/app/[lang]/admin/customer-accounts/{page.tsx,[id]/page.tsx}`, `features/customer-accounts/*`, admin navigation; `(auth)/login` ("Forgot password?" link), `(auth)/forgot-password`, `admin/reset-password`.

- [ ] **Step 1: Failing tests:** the nav item shows only with `customers.read`; status and session actions hidden without `customers.write`; the forgot-password page always shows the same neutral confirmation.
- [ ] **Step 2–4** + browser check. **Step 5: Commit** `feat(web): back-office customer accounts`.

### Task 19: Documentation and final verification

**Files:** `docs/architecture/AUTH.md` (customer audience, customer Google, owner recovery by e-mail and by command, advice to protect the owner mailbox with two-step verification), `docs/architecture/EMAIL.md` (new: transports, outbox, Brevo setup with SPF/DKIM/DMARC), `.env.example`.

- [ ] **Step 1:** Full verification — `apps/api`: `npx tsc --noEmit`, `npx oxlint`, `npx vitest run`, `npx vitest run --config ./vitest.config.e2e.ts`, `npx nest build`; `packages/database`: build + tsc; `apps/web`: `npx tsc --noEmit`, `npx vitest run`, `npx next build`. All green; counts recorded.
- [ ] **Step 2:** Dev DB: all migrations applied; pre-existing row counts unchanged.
- [ ] **Step 3:** Independent code review of the phase range (superpowers:requesting-code-review); fix Critical/Important findings test-first.
- [ ] **Step 4: Commit** `docs: phase 2 architecture and setup`. No merge, no push.
