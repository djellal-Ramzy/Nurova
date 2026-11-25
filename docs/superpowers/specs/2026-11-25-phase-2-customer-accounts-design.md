# Phase 2 — Customer accounts, email service, Google sign-in

**Status:** approved (2026-11-25) · e-mail provider: **Brevo** · **Date:** 2026-11-25 · **Branch:** `security/phase-0-hardening`

## Intent

NUVORA is one store (no multi-tenancy, no `storeId`) selling mostly cash on
delivery in Algeria. Most buyers never create anything: they open a product
page and order through a short form (name, phone, wilaya, address). The phone
is their identity; they rarely give an e-mail. That must stay exactly as easy.

Customer accounts exist for **loyalty and marketing**: registered customers get
coupons and promotions reserved to them and receive offers **by e-mail**. So an
account is, at its core, a **verified e-mail address** the store may write to,
plus the comfort of a saved profile, addresses and order history. Signing in
with Google must make that one click.

Staff (owner, administrator, managers, agents) keep their separate back office
and may also sign in with Google, without Google ever granting them anything.

## Goals

1. Customers can register with e-mail + password, verify the e-mail, sign in,
   reset a forgotten password, and manage profile, addresses, sessions and their
   marketing-email consent.
2. Customers can sign in (and register) with Google.
3. Staff can link a Google account to their existing back-office account and
   then sign in with it. Google never creates a staff account or changes a role.
   Staff can reset a forgotten password by e-mail, and staff can support
   customer accounts from the back office.
4. A provider-independent e-mail service sends: e-mail verification, password
   reset, security notifications, account notifications. Swapping providers is
   configuration, not code in the auth logic.
5. Guest checkout is untouched. The data model leaves a clean path to attach a
   customer's past guest orders once their phone is verified (later phase).

## Non-goals (this phase)

- Checkout and the orders API (they do not exist yet). Order history is built
  against the schema and shows an empty state until checkout ships.
- The coupon/promotion engine and marketing campaigns. This phase delivers the
  identity, the consent and the e-mail channel they need.
- Linking guest orders (needs phone verification by SMS: later, with an SMS
  provider). Phone OTP of any kind.
- MFA for customers; changes to staff TOTP (still fail-closed).
- Brevo bounce/complaint webhooks and campaign tooling (later phases).

## Anti-goals (would be a failure even if it "works")

- Any friction added to the guest order form.
- A Google sign-in that can reach a staff account the person did not explicitly
  link while signed in, or that changes any role or permission.
- A customer token accepted anywhere in the back office, or the reverse.
- Account-only coupons farmable with throwaway e-mails (see Abuse).
- Telling an anonymous caller whether an e-mail has an account.
- Marketing e-mail to anyone who did not opt in, or without one-click unsubscribe.

## Constraints

- TypeScript only; NestJS API + Next.js web; Prisma migrations additive, one
  concern each, each with `rollback.sql`, applied with `migrate deploy`;
  existing data preserved. Tests first. The app DB role stays least-privileged.
- ar / fr / en, RTL for Arabic, in the web app **and in e-mails**.
- Same security baseline as phase 0/1: Argon2id, session-bound short JWT,
  rotating refresh cookie with reuse detection, CSRF double submit, route
  access declared on every route (fail closed), audited security events,
  explicit transaction timeouts.

## Approaches considered (customer identity)

| | A. E-mail + password, phone unverified **(chosen)** | B. A + phone OTP at sign-up | C. Passwordless e-mail link |
|---|---|---|---|
| Fits "offers by e-mail" | yes | yes | yes |
| Cost | e-mail only | an SMS per sign-up | e-mail only |
| Sign-up friction | low (+ Google: one click) | higher | sign-in needs a mailbox switch every time |
| Coupon farming | contained by per-phone limits at order time | strongest | as A |
| Guest-order linking | later (needs SMS) | day one | later |

You picked **A, plus Google sign-in for customers** (this widens the earlier
"Google for staff only, initially" decision to customers as well).

## Design

### Two separate worlds

Staff and customers never share a table, a token or a cookie.

| | Staff (exists) | Customer (new) |
|---|---|---|
| Accounts | `users` | `customer_accounts` |
| Sessions | `sessions` | `customer_sessions` |
| Access JWT | `aud = "staff"` | `aud = "customer"` |
| Refresh cookie | `nv_rt`, path `/api/auth` | `nv_crt`, path `/api/customer/auth` |
| CSRF cookie | `nv_csrf` | `nv_ccsrf` |
| Route marker | `@RequirePermissions` / `@Authenticated` | `@CustomerAuthenticated()` (new) |

Each guard rejects the other audience. The route-access resolver gains the
fourth marker and still fails closed on none or several.

### Data model (all additive)

- **`customer_accounts`**: id (uuid v7), `email` (normalized, unique),
  `email_verified_at`, `password_hash` (nullable: Google-only accounts),
  `full_name`, `phone_e164` (nullable, *unverified*, only to prefill the order
  form), `locale` (ar|fr|en), `marketing_email_opt_in` + `marketing_opt_in_at`,
  `is_active`, `last_login_at`, timestamps, `deleted_at`.
  It does **not** point at `customers`: that table is keyed by phone, and an
  unverified phone must never grant access to that phone's orders.
  E-mail uniqueness is a partial unique index `WHERE deleted_at IS NULL`, so an
  anonymised (deleted) account frees its address. Customer e-mails never go
  into `audit_logs` (append-only, cannot be erased): audit rows reference the
  account id only. *(My call.)*
- **`account_consents`**: append-only history of marketing opt-in / opt-out
  and terms acceptance: account, `kind` (marketing_email | terms), `granted`,
  `policy_version`, `source` (signup | google_signup | account | unsubscribe
  link), timestamp, IP hash. The boolean on the account is the current state;
  this table is the proof. *(My call.)*
- **`customer_sessions`**: same shape and rules as `sessions`.
- **`account_addresses`**: an account's saved addresses (wilaya, commune,
  address line, landmark, default flag). Separate from `customer_addresses`,
  which belong to the phone-keyed `customers` rows.
- **`orders.customer_account_id`** (nullable FK + index): set when a signed-in
  customer orders. "My orders" = orders with my account id.
- **`external_identities`**: `provider` ('google'), `subject` (Google `sub`),
  `audience` ('staff' | 'customer'), `email_at_link`, and exactly one of
  `user_id` / `customer_account_id`, matching the audience (CHECK). Unique
  `(provider, subject, audience)`: the owner may use the same Google account
  for the back office and as a shopper; each audience only ever looks up its
  own rows, so neither side can block or reveal the other. `created_at`,
  `last_used_at`. Identities are matched by `sub`, never by e-mail.
  *(Builder-check answer; my call.)*
- **`account_tokens`**: single-use tokens: `purpose`
  (verify_email | reset_password | change_email), subject (user or customer
  account, CHECK exactly one), `token_hash` (SHA-256; the raw token only ever
  travels in the e-mail link), `expires_at`, `used_at`. Staff password reset by
  e-mail uses the same table.
- **E-mail outbox**: reuse `notification_messages` (channel `email`) as the
  durable queue; bodies that contain a token are blanked once sent.
- Existing `customers.password_hash` / `customers.email` stay unused and
  untouched (no data to migrate).
- Customer sign-in throttling reuses `auth_attempts` with a namespaced
  identity key (`customer:` + hash), same reserve-then-count rules.

Future guest-order linking: a later migration adds
`customer_accounts.verified_customer_id` set only after an SMS code proves the
phone; orders of that `customers` row then appear in the history.

### Customer flows

- **Register** (email, password, full name, optional phone, locale, marketing
  opt-in unchecked by default, terms/privacy acceptance required and recorded
  with its policy version). Response is identical whether the e-mail is new or
  taken. If taken by a verified account, its owner receives "someone tried to
  register with your address". If taken by an **unverified** account, the new
  password replaces the old one only once the link is clicked: a fresh
  verification link is sent to the address, so only the mailbox owner can
  complete it, and completing it revokes the old sessions. *(My call.)*
- **Unverified accounts are deleted after 7 days** by the maintenance job, so
  an address can never stay squatted. *(My call.)*
- **Forgot password on an unverified account** works too: completing the reset
  proves the mailbox, so the account becomes verified and all its sessions
  are revoked (same defence as the Google path). *(My call.)*
- **Verify e-mail**: link valid 24 h, single use. **Sign-in is refused until
  the e-mail is verified** (with a "resend link" action). This also closes the
  account pre-hijacking hole (someone registering a victim's address first).
- **Sign in**: e-mail + password, same lockout model as staff.
- **Forgot / reset password**: always "if an account exists, we sent a link";
  link valid 30 min, single use; reset revokes every session and sends a
  security notice.
- **Account area**: profile, addresses, order history (empty until checkout),
  change password (notice e-mail), change e-mail (link to the new address,
  notice to the old one), active sessions (revoke one / all), linked Google
  account, marketing consent (opt in/out; every marketing e-mail will carry a
  one-click unsubscribe link).
- **Delete account** (this phase, decided): the customer confirms with their
  password (or a fresh Google sign-in). Name, e-mail and phone on the account
  are anonymised, `deleted_at` set, sessions revoked, Google identity and
  saved addresses removed, marketing consent withdrawn (recorded). Orders keep
  their own snapshot. The address is free to register again.

### Staff additions (decided)

- **Self-service password reset by e-mail for all staff, owner included**:
  "forgot password" on the back-office login; link valid 30 min, single use;
  completing it revokes every session of that staff member and sends a
  security notice. An account with TOTP enabled stays fail-closed (no reset
  by e-mail). Same anti-enumeration and per-address sending limits as for
  customers. AUTH.md's "admins set passwords out of band" becomes "or the
  staff member resets by e-mail".
- **Customer accounts in the back office** (minimum): list and search
  accounts (no export), view one (profile, verification state, consent state,
  sessions, linked Google), activate/deactivate (deactivation revokes its
  sessions), revoke its sessions, resend the verification link. Guarded by the
  existing `customers.read` / `customers.write`; every change audited (account
  id, never the e-mail). Exporting opted-in addresses waits for the campaigns
  phase.

### Google sign-in (both audiences)

OpenID Connect authorization-code flow with PKCE, `state` and `nonce`, handled
by the API (`/api/auth/google/*` for staff, `/api/customer/auth/google/*` for
customers). The ID token is verified (issuer, audience, expiry, nonce,
`email_verified = true`). One Google OAuth client, two redirect URIs.

- **Staff**: Google never creates an account. A staff member links Google from
  the back-office account page while signed in and after re-entering their
  password; the Google e-mail must equal their staff e-mail. From then on,
  "Sign in with Google" finds the staff user by `sub`; an unknown `sub` is
  refused with the same generic message. Role and permissions are whatever the
  account already has. Optional `GOOGLE_STAFF_ALLOWED_DOMAINS` restricts staff
  Google sign-in to a Workspace domain. An account with TOTP enabled stays
  fail-closed. Unlinking is allowed (password stays usable).
- **Customers**: known `sub` → sign in. Unknown `sub`, account with the same
  e-mail exists → link it (Google proves control of that mailbox) and send a
  "Google was linked" notice; if that account was still unverified, it becomes
  verified, its password is removed and its sessions revoked (pre-hijack
  defence). No account → create one, e-mail already verified, no password
  (one can be set later through "forgot password"). A first Google sign-up
  then shows one short screen: terms acceptance (required) and the marketing
  opt-in checkbox (unchecked); until it is completed, the session can only
  reach that screen. *(My call.)*
- Every link, unlink and Google sign-in is audited.

### E-mail service

```
AuthService / CustomerAuthService ──► EmailService (what to say, to whom)
   sendVerification · sendPasswordReset · sendSecurityNotice · sendAccountNotice
        │ renders ar/fr/en templates (text + HTML, RTL for ar), from code
        ▼
   outbox (notification_messages, channel email) ──► dispatcher (retry, backoff,
        dead after N; one instance at a time like the maintenance job)
        ▼
   EmailTransport port ──► LogTransport (dev/test) · BrevoTransport (production)
```

- Business code only calls `EmailService`; the provider is chosen by
  `EMAIL_TRANSPORT` plus its credentials. Production refuses `log`.
- This phase ships `LogTransport` (dev and tests: nothing leaves the machine)
  and `BrevoTransport` (Brevo transactional HTTP API, `POST /v3/smtp/email`
  with an `api-key` header, plain `fetch`, no SDK; Brevo's message id is
  stored for later webhooks). Another provider = one more adapter.
- Until the store's sending domain is verified in Brevo (SPF, DKIM, DMARC),
  environments run with `EMAIL_TRANSPORT=log`.
- Security and account e-mails are templates in code (reviewed, versioned);
  marketing templates will live in the database later.
- Sending limits per address (e.g. 3 verification or reset mails per hour) to
  stop e-mail bombing; never reveal whether the address exists.

### Abuse

E-mails are free to create, so account-only coupons will be limited per
**delivery phone** (`customers` row) at order time, using the existing
`usage_limit_per_customer` and `coupon_redemptions.customer_id`. A farmer with
ten accounts and one phone still gets one coupon. Enforced in the coupon phase.

### Web app

- Storefront: register, sign in (with "Continue with Google"), verify e-mail,
  forgot/reset password, and an account area (profile, addresses, orders,
  security, marketing preference). Header shows the account state.
- Back office: "Sign in with Google" on the login page; "Link / unlink Google"
  on the account page.
- Everything in ar/fr/en with RTL.

## E-mail provider options (decided: Brevo)

Prices from public sources, Nov 2026; confirm on each pricing page before
committing.

| Provider | Free tier | Paid entry | ~100k/month | Marketing (offers) | Notes |
|---|---|---|---|---|---|
| **Brevo** | 300/day | from $9/mo | ~$69 | yes, campaign editor for non-developers | EU-based; transactional + marketing in one account |
| **Resend** | 3,000/mo (100/day) | $20/mo (50k) | $35/mo | broadcasts | best developer experience, React e-mail templates |
| **Amazon SES** | none permanent (credits for new AWS accounts) | ~$0.10 per 1,000 | ~$10 | build it yourself | cheapest; you build suppression, bounces, analytics |
| **Postmark** | 100/mo | $15/mo (10k) | ~$134 | separate broadcast stream | best deliverability reputation; most expensive |

**Recommendation: Brevo**, because offers by e-mail are the point of accounts
and Brevo lets you run campaigns yourself from its interface, while the app
sends verification and security mail through the same domain and reputation.
Resend is the alternative if campaigns will be built inside NUVORA's back office.

**Configuration you will need, whatever the provider:** a sending domain you
control (e.g. `mail.<your-domain>`) with SPF, DKIM and DMARC DNS records; a
`From` address and name; an API key or SMTP credentials (in `.env`, never in
git); later a webhook endpoint for bounces and complaints.

New settings: `EMAIL_TRANSPORT` (log | brevo), `EMAIL_FROM`, `BREVO_API_KEY`, `PUBLIC_WEB_URL`
(for links), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`GOOGLE_STAFF_ALLOWED_DOMAINS`, `CUSTOMER_JWT_*` lifetimes.

## Left to the builder

Library choices (OIDC client, SMTP client, template rendering), exact token
and lockout numbers within the ranges above, file layout following the
existing modules, test doubles (in-memory e-mail transport, fake Google
issuer with a local signing key), and the order of tasks in the plan.
