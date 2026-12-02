# Content module: store pages and homepage sections (design)

Status: draft for approval (2026-12-02).

## 1. Intent

Today every word on the NUVORA storefront's home page and on its six content
pages (about, FAQ, delivery and returns, privacy, terms, contact) lives in the
web app's dictionaries. Changing a headline, adding a seasonal banner or
fixing a policy line needs a developer and a deploy.

The owner asked for the store pages and the homepage sections to be managed
from the back office instead of static text, in a professional design with
full animation. They chose:

- the homepage sections that exist today, plus a new **banner** section;
- **typed settings per section kind** (each kind has its own known fields and
  its own admin form), over a generic field list.

## 2. Goals

1. **Pages** (`/admin/content/pages`): the six pages, each editable per
   language (AR required, FR and EN optional) with a title, a markdown body
   and SEO title/description, and a published switch.
2. **Homepage** (`/admin/content/home`): an ordered list of sections. Staff
   add, edit, reorder, show/hide and schedule (start/end date) sections; each
   kind has a form with per-language text and Cloudinary images.
3. **Storefront**: the home page and the six pages read the published content
   from the API, with today's dictionary copy as the fallback.
4. **Design and motion**: each section kind has a deliberate, polished layout
   and motion in the NUVORA design system, RTL-correct, light and dark,
   honouring `prefers-reduced-motion`.
5. Every staff change is audited; `content.read` / `content.write` gate the
   back office.

## 3. Non-goals

- Custom pages beyond the six (`custom:xxx` keys), editable page URLs/slugs,
  a menu editor.
- Reviews, newsletter and custom-HTML sections (no backend for the first two;
  the third would let staff inject scripts).
- Drafts, version history, preview of unpublished content, WYSIWYG editing.
- Campaign landing pages (`LandingPage` belongs to the marketing module).
- Generating images automatically: Higgsfield is an optional tool used only
  when the owner asks (section 10).

## 4. Anti-goals (failure even if it works)

- A broken or empty homepage because of content: a bad, half-filled or
  missing section must never break the page; with nothing configured the
  store looks exactly as it does today.
- Any path for staff text to become HTML or script on the storefront.
- Motion that delays reading, moves layout, or runs when the visitor asked
  for reduced motion.
- Arabic as an afterthought: RTL layout, Cairo type and Arabic copy are the
  primary case.
- A slower home page: content adds one cached request, not a waterfall.

## 5. Constraints

- Stack: NestJS API (`apps/api`), Prisma/PostgreSQL (`packages/database`),
  contracts in `packages/contracts`, validation in `packages/validation`,
  Next.js 16 web (`apps/web`), shadcn/ui on Base UI, TanStack Query, `motion`
  (already used by `components/motion/reveal.tsx`).
- **No migration.** The tables already exist:
  - `Page` (`key` unique, `isActive`), `PageTranslation` (`pageId`+`locale`
    key, `title`, `slug` unique per locale, markdown `body`, SEO fields);
  - `HomepageSection` (`kind` string, `config` JSON, `position`, `isActive`,
    `startsAt`, `endsAt`). The schema comment listing old kind names is
    updated to the kinds below.
- Markdown goes through the existing safe subset (`apps/web/src/lib/markdown.ts`
  and `components/shared/markdown-view.tsx`): it never produces HTML.
- Media go through the existing Cloudinary signed-upload flow.
- Repo rules: no magic numbers, no nested ternaries, every regex commented
  with a regex101 link; no secrets in committed files; the owner's uncommitted
  storefront edits (home page, `home-catalog.tsx`, `home-hero-art.tsx`,
  `components/motion/`, `features/storefront/assets/`, `globals.css`,
  dictionaries) are built upon but never staged unless the owner says so.

## 6. Approaches considered

1. **Typed settings per kind (chosen).** A zod schema per kind in shared
   code defines its fields; `config` stores them; the API rejects anything
   that does not match; the admin has one form per kind; the storefront has
   one typed component per kind. Adding a kind later needs code, in exchange
   for always-valid data and clear forms.
2. Generic field lists. Fast to extend, but vague forms, no validation, and
   a storefront that has to guess. Rejected: easy to break the homepage.
3. A separate translations table for sections. Cleaner relationally but needs
   a migration and adds nothing: translations fit inside `config`.

## 7. Data model

### 7.1 Pages

Fixed keys: `about`, `faq`, `delivery_returns`, `privacy`, `terms`,
`contact`. The storefront routes stay fixed (`/about`, `/faq`,
`/delivery-returns`, ...); the API sets each translation's `slug` to the
route segment (`delivery-returns` for `delivery_returns`) and it is not
editable.

A page row is created on the first save. Per locale: `title` (required,
≤ 120), `body` markdown (required, ≤ 20 000), `seoTitle` (≤ 70),
`seoDescription` (≤ 160). An AR translation is required to publish
(`isActive = true`). FR/EN may be absent.

Page-specific body conventions (shown as help text in the editor):

- **FAQ**: each `### ` heading is a question; the text until the next `###`
  is its answer. The storefront keeps the accordion and the `FAQPage`
  structured data. Text before the first question becomes the intro.
- **Contact**: the body is shown above the contact channels; the channels
  (email, phone, address) keep coming from the store configuration.
- Others: `##` headings become the sections of today's two-column prose
  layout; text before the first heading is the lead paragraph.

### 7.2 Localized text

Section text fields are `LocalizedText = { ar: string; fr?: string; en?: string }`
(AR required, trimmed, per-field max length). Image fields are
`ContentImage = { publicId, width, height, alt: LocalizedText }`.

### 7.3 Section kinds and their config

| Kind | Fields |
|------|--------|
| `hero` | `eyebrow?`, `title`, `lead`, `primaryCta {label, href}`, `secondaryCta? {label, href}`, `image?` (none = today's 3D hero art) |
| `collections` | `title`, `items[1..4]`: `{label, note?, href, image?}` (no image = today's built-in art by position) |
| `categories` | `title` (tiles come from the live category tree) |
| `new_arrivals` | `title`, `count` (4..12, default 8) (products from the catalogue) |
| `steps` | `title`, `items[2..6]`: `{title, body}` |
| `promises` | `title`, `items[2..6]`: `{icon, title, body}`, `icon` from a fixed list of lucide names |
| `help_cta` | `title`, `body`, `primaryCta`, `secondaryCta?` |
| `banner` | `eyebrow?`, `title`, `body?`, `cta?`, `image` (required), `mobileImage?`, `tone` (`spruce`/`aurora`/`dawn`/`bone`), `layout` (`split`/`overlay`) |

`href` is an internal path starting with `/` (the storefront prefixes the
locale; may end with a `#fragment`), an in-page anchor `#fragment`, or an
`https://` URL; anything else is rejected.

At most one `hero` and one `steps` section may exist (API rejects a second:
the page has one `h1`, and `#how-it-works` is linked from the hero and from
`unavailable-pages.tsx`). The steps section keeps the id `how-it-works`;
other sections get ids derived from their section id. Other kinds (banners
especially) may repeat.

The pre-opening switch (`STOREFRONT_FEATURES.catalog`) still applies: when it
is off, `collections`, `categories` and `new_arrivals` sections are not
rendered even if active, and the hero shows the pre-opening badge (from the
dictionary, not a config field).

The kind schemas live in `packages/validation` (shared by API and web);
response types in `packages/contracts`.

## 8. API (`apps/api/src/modules/content`)

Back office (`content.read` for reads, `content.write` for writes):

- `GET /content/pages`: the six keys with status, languages present,
  `updatedAt` (keys without a row show as "default text").
- `GET /content/pages/:key`, `PUT /content/pages/:key` (all translations +
  `isActive` in one body; full replace of translations).
- `GET /content/sections`: all sections, ordered.
- `POST /content/sections`, `PATCH /content/sections/:id` (config,
  `isActive`, `startsAt`, `endsAt`), `DELETE /content/sections/:id`.
- `PUT /content/sections/order` with the full list of ids (positions
  rewritten in one transaction; the list must match the existing ids).
- `POST /content/sections/bulk` creating several sections at once (used by
  "Start from the current homepage", see 9.2); only allowed when the table
  is empty.
- `POST /content/media/signatures`: Cloudinary upload signature under a
  `content/` folder (mirrors the product media signature, gated by
  `content.write`).

Public (no auth, `Cache-Control` like the catalogue):

- `GET /content/pages/:key/public?locale=fr` → `{ key, locale, title, body,
  seoTitle, seoDescription, updatedAt }` for a published page that has that
  locale; 404 otherwise.
- `GET /content/home?locale=fr` → `{ configured: boolean, sections: [...] }`:
  active sections whose schedule window contains now, ordered, each with its
  config resolved to plain strings for the locale (missing FR/EN falls back
  to AR, the catalogue's rule) and image URLs built server-side.
  `configured = false` when no section is visible right now (no rows, all
  hidden, all outside their schedule, or none parses), so the store never
  shows an empty homepage: it falls back to the dictionary homepage.

Validation: config is parsed with the kind's schema on every write; an
unknown kind or invalid config is a 400 with field paths. On read, a row that
no longer parses is skipped (logged), never returned half-valid.

Audit (new `AUDIT_ACTIONS`): `content.page_updated`, `content.section_created`,
`content.section_updated`, `content.section_deleted`,
`content.sections_reordered`, `content.sections_imported`, with ids and
changed field names (not full bodies) in the details.

Media: content images are referenced by `publicId` in `config`; the existing
media cleanup must not treat `content/` assets as orphans (the builder checks
`media-cleanup.service.ts` and excludes or accounts for them).

Tests: unit tests for the kind schemas and href rule; e2e
`content.e2e-spec.ts` covering permissions (no permission → 403, read-only
cannot write), page save/publish rules (AR required), section CRUD,
reorder, schedule window and locale fallback in the public endpoints, and
audit rows.

## 9. Back office (`apps/web`, `/admin/content`)

### 9.1 Pages

- List: six rows (page name, published/default text badge, language chips,
  last update), each opening the editor.
- Editor: language tabs (AR first, RTL inputs for AR), title, markdown body
  with the product editor's markdown editor and preview, SEO fields with
  counters, the page's convention as help text (FAQ, contact), published
  switch (disabled until AR is filled), save with toast and unsaved-changes
  guard. "View on store" link.
- A page with no saved row opens pre-filled with today's dictionary copy in
  all three languages, converted to markdown (`##` sections; FAQ as `###`
  questions), so the owner edits instead of retyping. Nothing is stored until
  they save. The converter lives in the web app with unit tests.

### 9.2 Homepage

- A vertical list of sections: kind icon, title (in AR), status (live,
  hidden, scheduled, ended), schedule dates. Reorder by drag (motion
  `Reorder`) and by keyboard-accessible move up/down buttons; show/hide
  toggle inline; edit opens a sheet with the kind's form; delete asks for
  confirmation.
- "Add section" picks a kind from a small gallery with a schematic preview
  of each kind.
- When the table is empty: an empty state explaining the store shows its
  default homepage, with "Start from the current homepage", which posts the
  seven current sections built from the web dictionaries (all three
  languages) so the owner edits instead of retyping.
- Forms: per-field language tabs or side-by-side AR/FR/EN inputs, image
  fields using the Cloudinary upload (preview, alt text per language),
  repeatable items (steps, promises, collections) with add/remove/reorder,
  icon picker for promises, tone and layout pickers for banners.

### 9.3 Wiring

Remove `content` from `PLANNED_ADMIN_MODULES`, add it to the live admin
navigation (`features/admin/navigation.ts`), dictionaries for the admin
screens in ar/fr/en.

## 10. Storefront

- `features/content/content-api.ts`: server reads with `'use cache'` +
  `cacheLife('minutes')` like `catalog-api.ts` (a change shows within about a
  minute); errors and 404 fall back silently to the dictionary.
- **Home**: if `configured` is false (or the request fails), render today's
  page from the dictionaries, unchanged. Otherwise render the returned
  sections in order through one component per kind (if no hero is visible,
  a visually hidden `h1` with the store title keeps the outline); the hero's 3D art,
  catalogue-driven sections and the owner's current visual work are reused,
  not rewritten. Each data section keeps its `Suspense` skeleton.
- **Pages**: published content for the locale → rendered from markdown
  (prose layout, FAQ accordion + structured data, contact intro + channels);
  otherwise today's dictionary copy. Metadata uses the SEO fields, then the
  title, then the dictionary.

## 11. Design and motion

Design runs through the `ui-ux-pro-max` skill (plus `ui-styling`,
`design-system`, `banner-design`, `brand`) inside the NUVORA system: Spruce /
Aurora / Dawn / Bone tokens from `globals.css`, Sora / Manrope / Cairo,
existing type scale and radius.

Motion (via `motion`, extending `components/motion/`), each with a purpose:

- Hero: the existing word reveal, lead and actions in sequence; an uploaded
  image eases in with a soft scale and a subtle scroll parallax.
- Banner: image mask reveal on entering the viewport, text staggered after
  it, light parallax on the image; the CTA has a hover arrow nudge.
- Steps: items stagger in and a connecting line draws between the numbers.
- Promises / collections / categories: staggered rise; cards lift on hover.
- Pages: intro fades in; prose sections reveal as they scroll in; the FAQ
  accordion animates height.
- Admin: list items animate on reorder/add/remove (layout animations).
- `prefers-reduced-motion`: everything renders in its final state, no
  parallax, no line drawing. Only transform and opacity are animated; no
  layout shift.

All layouts mirror in RTL (directional icons flip, logical properties), and
are checked in AR/FR/EN, light and dark, mobile and desktop.

## 12. Higgsfield (optional visuals)

`.mcp.json` declares the Higgsfield MCP (`https://mcp.higgsfield.ai/mcp`,
http, no secret). It works only after the owner signs in through `/mcp`.
Nothing is generated without the owner's go-ahead for each request; prompts
never contain personal or customer data. Generated images are uploaded
through the admin's Cloudinary flow like any other image. The feature ships
complete without it.

## 13. Calls made by the designer (correctable)

- Missing FR/EN section text falls back to AR (the catalogue's rule); a page
  missing a locale falls back to that locale's dictionary copy.
- "Published" for a page = `isActive` with an AR translation.
- The homepage switches from dictionary to database as soon as one section
  is visible; with none visible it falls back to the dictionary homepage.
  "Start from the current homepage" seeds all seven.
- One hero and one steps section at most; banners and others may repeat;
  links may be `#anchors`.
- The pre-opening switch keeps hiding catalogue sections and showing the
  badge.
- Unsaved pages open pre-filled with today's copy as markdown.
- Changes appear on the store within about a minute (cache), no instant
  purge.
- Page URLs stay fixed.

## 14. Done

API + admin screens + storefront reading the content; `pnpm lint`,
`check-types`, API `test` / `test:e2e`, web `test` green; browser checks in
AR/FR/EN, light/dark, mobile; one commit per task; no push without approval.
