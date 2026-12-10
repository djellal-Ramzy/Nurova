# Content Module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store pages and homepage sections are edited in `/admin/content` and read by the storefront, with today's dictionary copy as fallback.

**Architecture:** Zod schemas per section kind in `@nuvora/validation` are the single definition of what a section holds; a NestJS `content` module stores pages in `Page`/`PageTranslation` and sections in `HomepageSection.config`, with admin CRUD and two cached public reads. The web app adds a `features/content` feature (admin screens + storefront fetchers/renderers); the home page and the six pages switch to API content when present.

**Tech Stack:** NestJS + Prisma + class-validator (API), zod 4 (shared schemas), Next.js 16 `'use cache'`, TanStack Query, shadcn/ui on Base UI, `motion`, vitest, supertest.

**Spec:** `docs/superpowers/specs/2026-12-02-content-module-design.md`

## Global Constraints

- No Prisma migration; models `Page`, `PageTranslation`, `HomepageSection` as they are (only the `kind` comment in `schema.prisma` is updated).
- Page keys: `about`, `faq`, `delivery_returns`, `privacy`, `terms`, `contact`; slug = route segment (`delivery-returns` for `delivery_returns`), never editable.
- Locales `ar` (required) / `fr` / `en` (reuse `CONTENT_LOCALES`, `REQUIRED_CONTENT_LOCALE` from `packages/validation/src/catalog.ts`).
- Page limits: title ≤ 120, body ≤ 20 000, seoTitle ≤ 70, seoDescription ≤ 160.
- Section kinds: `hero`, `collections`, `categories`, `new_arrivals`, `steps`, `promises`, `help_cta`, `banner`. At most one `hero` and one `steps`.
- `href`: `/path` (optional `#frag`), `#frag`, or `https://…`; nothing else.
- Missing FR/EN section text → AR. Page missing a locale → dictionary copy of that locale.
- Public reads cached ~1 minute (`'use cache'` + `cacheLife('minutes')`, API `Cache-Control` like the catalogue).
- Markdown only through `apps/web/src/lib/markdown.ts` / `components/shared/markdown-view.tsx` (never HTML).
- Repo rules: no magic numbers (named constants), no nested ternaries, every regex has an example comment and a regex101 link.
- Permissions: `content.read` (reads), `content.write` (writes); public endpoints unauthenticated.
- Motion: `motion/react`, transform/opacity only, everything final-state under `prefers-reduced-motion`; RTL mirrored; light + dark.
- Owner's uncommitted edits (`(store)/page.tsx`, `globals.css`, `home-catalog.tsx`, `home-hero-art.tsx`, `components/motion/`, `features/storefront/assets/`, `user-form-dialog.tsx`, dictionaries `ar/en/fr.ts`) are built upon but never staged. When a task must touch `ar/en/fr.ts`, stage only its own hunks (`git diff <file>` → keep own hunks → `git apply --cached`).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. One commit per task. No push.

## Review Focus

1. **Every section hidden / expired / unparsable** → storefront shows the dictionary homepage, not an empty page (Task 3 e2e `configured false when nothing visible`; Task 9 test).
2. **A section saved with FR missing, viewed in FR** → Arabic text, never an empty heading (Task 3 e2e `falls back to ar`).
3. **`javascript:` or `//evil.com` in a CTA href** → 400 on save (Task 1 test `rejects unsafe hrefs`).
4. **Content image left unattached** → not destroyed by the 24 h orphan cleanup once a section references it (Task 3 e2e `marks content uploads attached`).
5. **FAQ body with no `###` heading, or text before the first one** → renders as intro + zero questions without crashing; structured data omitted when empty (Task 8 test).

---

### Task 1: Shared section and page schemas

**Files:**
- Modify: `packages/validation/package.json` (add `zod` `^4.6.7`, same as web), `packages/validation/src/index.ts` (export)
- Create: `packages/validation/src/content.ts`
- Create: `packages/contracts/src/content.ts`, modify `packages/contracts/src/index.ts`
- Modify: `packages/database/prisma/schema.prisma` (comment on `HomepageSection.kind` only)
- Test: `apps/api/src/modules/content/content-schemas.spec.ts` (validation has no runner)

**Interfaces — Produces:**
- `PAGE_KEYS = ['about','faq','delivery_returns','privacy','terms','contact'] as const`, `type PageKey`, `PAGE_ROUTE: Record<PageKey,string>` (`delivery_returns → 'delivery-returns'`, others = key).
- `PAGE_LIMITS = { title: 120, body: 20000, seoTitle: 70, seoDescription: 160 }`.
- `SECTION_KINDS` (8 kinds above), `type SectionKind`, `SINGLETON_KINDS = ['hero','steps']`.
- `localizedText(max: number)` → zod `{ ar: string(min1,max), fr?: string(max), en?: string(max) }` (trimmed; empty fr/en become undefined).
- `contentImageSchema` → `{ publicId: string, width: int>0, height: int>0, alt: localizedText(160) }`.
- `hrefSchema` with `SAFE_CONTENT_HREF` regex (`/path[#frag]`, `#frag`, `https://…`).
- `PROMISE_ICONS = ['receipt-text','lock-keyhole','languages','badge-check','truck','shield-check','phone','wallet'] as const`.
- `BANNER_TONES = ['spruce','aurora','dawn','bone']`, `BANNER_LAYOUTS = ['split','overlay']`.
- `sectionConfigSchemas: { [K in SectionKind]: ZodType }` with the spec §7.3 fields and bounds (collections items 1..4, steps/promises items 2..6, new_arrivals count 4..12 default 8); `type SectionConfig<K>`.
- `parseSectionConfig(kind: string, config: unknown): { ok: true; kind: SectionKind; config: SectionConfig } | { ok: false; issues: { path: string; message: string }[] }`.
- `imagePublicIds(kind: SectionKind, config: SectionConfig): string[]` (every `publicId` in the config).
- Contracts: `AdminPageSummary { key; isActive; locales: ContentLocaleKey[]; updatedAt: string | null }`, `AdminPage { key; isActive; translations: Partial<Record<ContentLocaleKey, PageTranslationInput>>; updatedAt }`, `PageTranslationInput { title; body; seoTitle?; seoDescription? }`, `PublicPage { key; locale; title; body; seoTitle; seoDescription; updatedAt }`, `AdminSection { id; kind; config; position; isActive; startsAt; endsAt; updatedAt }`, `PublicHome { configured: boolean; sections: PublicSection[] }`, `PublicSection` = discriminated union on `kind` whose `LocalizedText` fields are resolved to `string` and images to `{ url: string; mobileUrl?: string; width; height; alt: string }`.

- [ ] **Step 1: Write failing tests** in `content-schemas.spec.ts`:
  - `accepts a minimal hero` (`{ title:{ar:'…'}, lead:{ar:'…'}, primaryCta:{label:{ar:'تسوق'},href:'/shop'} }` → ok).
  - `rejects a hero without Arabic title` → `ok:false`, issue path `title.ar`.
  - `rejects unsafe hrefs`: `javascript:alert(1)`, `//evil.com`, `http://x.dz`, `mailto:a@b` → each fails; `/shop`, `/shop#top`, `#how-it-works`, `https://nuvora.dz/x` pass.
  - `bounds repeatable items`: steps with 1 item fails, 7 fails, 2 passes; collections with 5 fails.
  - `defaults new_arrivals count to 8`; `rejects count 13`.
  - `rejects unknown kind 'custom_html'`.
  - `imagePublicIds lists banner image and mobileImage`.
- [ ] **Step 2: Run** `pnpm --filter @nuvora/api test content-schemas` → FAIL (module missing).
- [ ] **Step 3: Implement** `content.ts` files above; build the validation and contracts packages (`pnpm --filter @nuvora/validation build`, `pnpm --filter @nuvora/contracts build`).
- [ ] **Step 4: Run** the test again → PASS; `pnpm check-types` → no errors.
- [ ] **Step 5: Commit** `feat(content): shared page and section schemas`.

### Task 2: API pages (admin + public)

**Files:**
- Create: `apps/api/src/modules/content/content.module.ts`, `pages.controller.ts`, `pages.service.ts`, `pages.dto.ts`, `public-content.controller.ts`
- Modify: `apps/api/src/app.module.ts` (import `ContentModule`), `apps/api/src/modules/audit/audit.service.ts` (add the six `content.*` actions from spec §8)
- Test: `apps/api/test/content-pages.e2e-spec.ts`

**Interfaces:**
- Consumes: Task 1 `PAGE_KEYS`, `PAGE_ROUTE`, `PAGE_LIMITS`, contracts types; `pickRow` style from `catalog-public/localize.ts`; `AuditService` as used in `auth.service.ts`.
- Produces: `GET /api/content/pages` → `AdminPageSummary[]` (always 6, in `PAGE_KEYS` order); `GET /api/content/pages/:key` → `AdminPage` (404 `unknown_page` for other keys; a key with no row returns `{isActive:false, translations:{}, updatedAt:null}`); `PUT /api/content/pages/:key` body `{ isActive: boolean; translations: Partial<Record<locale, PageTranslationInput>> }` → `AdminPage`; `GET /api/content/pages/:key/public?locale=` → `PublicPage` or 404. Public responses set `Cache-Control` the same way `catalog-public.controller.ts` does.
- Rules: `PUT` replaces all translations in one transaction (upsert page, delete missing locales, upsert given ones, slug = `PAGE_ROUTE[key]`); `isActive:true` without `ar` → 400 `arabic_required`; audit `content.page_updated` with `{ key, locales, isActive }`.

- [ ] **Step 1: Write failing e2e tests** (pattern of `catalog-categories.e2e-spec.ts`; writer = a role with `content.write`, reader = role with only `content.read`, outsider = role without content permissions — read role grants in `packages/contracts/src/access-control.ts`):
  - `lists the six pages with default status`.
  - `outsider gets 403; reader cannot PUT (403)`.
  - `saves and publishes ar+fr` then `GET public?locale=fr` returns the FR title and `slug` is not exposed as editable.
  - `refuses to publish without Arabic` → 400 `arabic_required`.
  - `public 404 for unpublished page, for missing locale, for unknown key`.
  - `PUT removes a locale omitted from the body`.
  - `writes an audit row content.page_updated`.
- [ ] **Step 2: Run** `pnpm --filter @nuvora/api test:e2e content-pages` → FAIL.
- [ ] **Step 3: Implement** module, DTOs (class-validator, lengths from `PAGE_LIMITS`), service, controllers.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(api): content pages`.

### Task 3: API homepage sections, public home, content media

**Files:**
- Create: `apps/api/src/modules/content/sections.controller.ts`, `sections.service.ts`, `sections.dto.ts`, `public-home.service.ts`, `content-media.controller.ts`
- Modify: `content.module.ts` (import `MediaModule`), `public-content.controller.ts`, `apps/api/src/modules/media/...` only if `signUpload` needs a `content/` sub-folder name (pass name `content-<uuid>`; keep the storage folder check)
- Test: `apps/api/test/content-sections.e2e-spec.ts` (use `test/support/fake-media-storage.ts`)

**Interfaces:**
- Consumes: Task 1 `parseSectionConfig`, `SINGLETON_KINDS`, `imagePublicIds`; `MediaStorage.deliveryUrl`, `cloudinaryUpload` rows.
- Produces:
  - `GET /api/content/sections` → `AdminSection[]` by position.
  - `POST /api/content/sections` `{ kind, config, isActive?, startsAt?, endsAt? }` → `AdminSection` (appended last). 409 `singleton_kind` for a second hero/steps. 400 with `issues` from `parseSectionConfig`. 400 `invalid_schedule` when `endsAt <= startsAt`.
  - `PATCH /api/content/sections/:id` (any of `config`, `isActive`, `startsAt`, `endsAt`; config re-validated against the row's kind).
  - `DELETE /api/content/sections/:id` → 204.
  - `PUT /api/content/sections/order` `{ ids: string[] }` → `AdminSection[]`; 400 `order_mismatch` unless ids are exactly the current set.
  - `POST /api/content/sections/bulk` `{ sections: CreateSection[] }` → `AdminSection[]`; 409 `already_configured` when rows exist.
  - `POST /api/content/media/signatures` (`content.write`) → `MediaSignature` (same shape as products).
  - `GET /api/content/home?locale=` → `PublicHome`.
- Rules: every image `publicId` in a saved config must be a `cloudinaryUpload` row in the storage folder (400 `unknown_upload` otherwise) and gets `attachedAt` set. Public home: `isActive` and `(startsAt ?? -∞) <= now < (endsAt ?? +∞)`, rows failing `parseSectionConfig` skipped with a logged warning, texts resolved with locale → `ar`, images to `deliveryUrl` (banner `mobileImage` → `mobileUrl`); `configured = sections.length > 0`. Audit each write (`content.section_created/updated/deleted`, `content.sections_reordered`, `content.sections_imported`) with ids and changed field names.

- [ ] **Step 1: Write failing e2e tests:**
  - `permissions: reader lists, cannot create; outsider 403`.
  - `creates, edits and deletes a banner`; `rejects invalid config with field paths`.
  - `refuses a second hero (409 singleton_kind)`.
  - `reorders; rejects an order missing an id`.
  - `bulk import only into an empty table`.
  - `public home: configured false with no rows`, `configured false when nothing visible` (one hidden + one expired), `skips a row whose config no longer parses` (write bad JSON through `ctx.prisma`).
  - `public home honours the schedule window` (future `startsAt` hidden, past `endsAt` hidden).
  - `falls back to ar` (section with only `ar`, read with `locale=fr`).
  - `marks content uploads attached` (sign → save banner with that publicId → `cloudinaryUpload.attachedAt` not null); `rejects an unsigned publicId`.
  - `audit rows for create, reorder, import`.
- [ ] **Step 2: Run** `pnpm --filter @nuvora/api test:e2e content-sections` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; then `pnpm --filter @nuvora/api test` and `test:e2e` (whole suite) → PASS.
- [ ] **Step 5: Commit** `feat(api): homepage sections and public content`.

### Task 4: Web wiring: API client, dictionaries, navigation, routes

**Files:**
- Create: `apps/web/src/features/content/api.ts` (admin calls via the existing `services/api/http.ts` pattern used by `features/products/api.ts`), `apps/web/src/features/content/query.ts` (TanStack keys/hooks), `apps/web/src/features/content/content-api.ts` (storefront server reads, copy of `features/shop/catalog-api.ts` pattern: `'use cache'`, `cacheLife('minutes')`, null on 404 or failure)
- Create: `apps/web/src/i18n/dictionaries/content/{ar,fr,en}.ts` (admin copy: nav label, page names, kind names + descriptions, field labels, statuses, help text for FAQ/contact conventions, empty state, errors by API code)
- Modify: `apps/web/src/i18n/dictionaries/{ar,fr,en}.ts` (wire `admin.content` like `catalog`; stage own hunks only), `apps/web/src/config/capabilities.ts` (remove `content` from `PLANNED_ADMIN_MODULES`, add to `LIVE_ADMIN_MODULES`), `apps/web/src/features/admin/navigation.ts` (live item `{ key:'content', path:'/content', icon: FileTextIcon, permissions:['content.read'] }`)
- Create: `apps/web/src/app/[lang]/admin/content/page.tsx` (redirect to `/content/home`), `content/home/page.tsx`, `content/pages/page.tsx`, `content/pages/[key]/page.tsx` (placeholders rendered by Tasks 5–7 components)

**Interfaces — Produces:** `fetchPublicHome(locale): Promise<PublicHome | null>`, `fetchPublicPage(key: PageKey, locale): Promise<PublicPage | null>`; hooks `usePages()`, `usePage(key)`, `useSavePage(key)`, `useSections()`, `useCreateSection()`, `useUpdateSection()`, `useDeleteSection()`, `useReorderSections()`, `useImportSections()`, `useContentUpload()` (sign + direct Cloudinary upload, mirroring the product media card).

- [ ] **Step 1: Write failing test** `apps/web/src/features/content/content.test.ts`: `content is a live admin module` (`isPlannedModuleKey('content') === false`, `LIVE_NAV` has `content` with `content.read`); `dictionaries have the same content keys in ar/fr/en` (deep key comparison like `i18n.test.ts`).
- [ ] **Step 2: Run** `pnpm --filter web test content` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; `pnpm --filter web check-types` → PASS.
- [ ] **Step 5: Commit** (own hunks only in `ar/en/fr.ts`) `feat(web): content module wiring`.

### Task 5: Admin pages list and editor

**Files:**
- Create: `apps/web/src/features/content/pages/pages-screen.tsx`, `page-editor.tsx`, `page-defaults.ts`
- Test: `apps/web/src/features/content/pages/page-defaults.test.ts`

**Interfaces:**
- Consumes: Task 4 hooks; `features/products/components/editor/markdown-editor.tsx`; dictionaries `about/faq/deliveryReturns/privacy/terms/contact` of each locale.
- Produces: `defaultPageDraft(key: PageKey, dictionaries: Record<ContentLocaleKey, Dictionary>): AdminPage['translations']` — `##` per section with its paragraphs; FAQ as `### question\n\nanswer`; contact as its lead; title from the page's dictionary title, seoDescription from its lead.

- [ ] **Step 1: Invoke the `ui-ux-pro-max` skill** for the list and editor layout (product editor patterns, language tabs, AR first, RTL inputs).
- [ ] **Step 2: Write failing tests:** `about draft has one ## per dictionary section in ar/fr/en`; `faq draft has one ### per item`; `draft text round-trips through parseMarkdown without losing paragraphs`.
- [ ] **Step 3: Run** `pnpm --filter web test page-defaults` → FAIL.
- [ ] **Step 4: Implement** `page-defaults.ts`, list (six rows: name, published/default badge, language chips, updated date) and editor (language tabs, title, markdown editor + preview, SEO counters, convention help, published switch disabled until AR filled, unsaved-changes guard, "View on store", error toasts by API code); read-only when the user lacks `content.write`. Unsaved pages open pre-filled with `defaultPageDraft`.
- [ ] **Step 5: Run** tests → PASS; `pnpm --filter web lint check-types` → PASS.
- [ ] **Step 6: Commit** `feat(web): content pages editor`.

### Task 6: Admin homepage sections manager

**Files:**
- Create: `apps/web/src/features/content/home/sections-screen.tsx`, `section-row.tsx`, `kind-gallery.tsx`, `default-sections.ts`, `section-status.ts`
- Test: `apps/web/src/features/content/home/home.test.ts`

**Interfaces:**
- Produces: `defaultSections(dictionaries): CreateSection[]` (the seven current sections in today's order, texts in ar/fr/en from `home.*`; hero secondary CTA `#how-it-works`, collections hrefs as in `home-catalog.tsx`); `sectionStatus(section, now: Date): 'live' | 'hidden' | 'scheduled' | 'ended'`; `sectionHeadline(section): string` (AR title for the row).
- UI: ordered list with `motion` `Reorder` drag + move up/down buttons (keyboard), inline show/hide switch, edit (opens the kind's sheet from Task 7), delete with confirm, "Add section" gallery (schematic preview per kind; hero/steps disabled when present), empty state with "Start from the current homepage" (`useImportSections`). Layout animation on add/remove/reorder; reduced motion → none.

- [ ] **Step 1: Invoke `ui-ux-pro-max`** for the list, gallery and empty state.
- [ ] **Step 2: Write failing tests:** `defaultSections passes parseSectionConfig for every kind`; `defaultSections has 7 sections in today's order`; `sectionStatus covers live/hidden/scheduled/ended at boundaries` (now == startsAt → live, now == endsAt → ended).
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS; lint + check-types.
- [ ] **Step 6: Commit** `feat(web): homepage sections manager`.

### Task 7: Admin per-kind section forms

**Files:**
- Create: `apps/web/src/features/content/home/forms/section-sheet.tsx` (picks the form by kind, schedule fields, save), `localized-field.tsx` (AR/FR/EN inputs, AR required, RTL for AR), `image-field.tsx` (upload via `useContentUpload`, preview, per-language alt), `repeatable-items.tsx`, `href-field.tsx`, and one form per kind: `hero-form.tsx`, `collections-form.tsx`, `categories-form.tsx`, `new-arrivals-form.tsx`, `steps-form.tsx`, `promises-form.tsx` (icon picker from `PROMISE_ICONS`), `help-cta-form.tsx`, `banner-form.tsx` (tone + layout pickers with swatches)
- Test: `apps/web/src/features/content/home/forms/forms.test.ts`

**Interfaces:** Each form: `({ value, onChange, errors }: SectionFormProps<K>) => ReactNode`; the sheet validates with `sectionConfigSchemas[kind]` client-side and maps API `issues` paths to fields.

- [ ] **Step 1: Invoke `ui-ux-pro-max`** (and `banner-design` for the banner form preview).
- [ ] **Step 2: Write failing tests:** `issuesToFieldErrors maps 'items.1.title.ar' to the right field`; `emptyConfig(kind) produces a value each form can render` for all 8 kinds.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS; lint + check-types.
- [ ] **Step 6: Commit** `feat(web): section forms`.

### Task 8: Storefront pages read content

**Files:**
- Create: `apps/web/src/features/content/storefront/page-body.ts` (`splitProse(body)` → `{ lead: Block[]; sections: { title: string; blocks: Block[] }[] }` on `##`; `splitFaq(body)` → `{ intro: Block[]; items: { question: string; answer: Block[]; answerText: string }[] }` on `###`), `content-prose.tsx` (prose layout matching `prose-sections.tsx`, with `Reveal` per section)
- Modify: `apps/web/src/app/[lang]/(store)/{about,faq,delivery-returns,privacy,terms,contact}/page.tsx` (fetch `fetchPublicPage`; render content or today's dictionary output; metadata from seoTitle → title → dictionary)
- Test: `apps/web/src/features/content/storefront/page-body.test.ts`

- [ ] **Step 1: Write failing tests:** `splitProse puts text before the first ## in lead`; `splitFaq with no ### returns intro only and zero items`; `splitFaq answerText is plain text for structured data`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**; FAQ omits the JSON-LD script when there are no items; contact keeps the channel cards under the content intro. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(web): store pages from content`.

### Task 9: Storefront homepage sections and motion

**Gate (ask the owner first):** the home page and its motion/art files are the owner's uncommitted work. Before this task, ask whether to commit those edits as their own commit first. Without that, this task's commit would reference files that are not in git.

**Files:**
- Create: `apps/web/src/features/content/storefront/home-sections.tsx` (`ContentHome({ home, locale, t })`, renders sections in order; visually hidden `h1` with `t.meta.title` when no hero; catalogue kinds skipped when `STOREFRONT_FEATURES.catalog` is false; hero shows the pre-opening badge then), one component per kind under `storefront/sections/`, reusing `HomeHeroArt`, `HomeCollections`/`HomeCategories`/`NewArrivals` (passing title/items/count props), and `Suspense` skeletons
- Create: `apps/web/src/components/motion/parallax.tsx` (`Parallax` scroll-linked translate, off under reduced motion), `mask-reveal.tsx` (clip-path inset reveal), `draw-line.tsx` (steps connector, `pathLength`)
- Modify: `apps/web/src/app/[lang]/(store)/page.tsx`: `const home = await fetchPublicHome(locale)`; `home?.configured ? <ContentHome …/> : <today's tree>`
- Modify (props only, if needed): `home-catalog.tsx` to accept title/count/items overrides
- Test: `apps/web/src/features/content/storefront/home-sections.test.ts`

- [ ] **Step 1: Invoke `ui-ux-pro-max`, `banner-design` and `design-system`** for the banner tones/layouts and section motion, inside the Spruce/Aurora/Dawn/Bone tokens and Sora/Manrope/Cairo.
- [ ] **Step 2 (optional, owner's go-ahead per request): Higgsfield.** If the owner has signed in to the Higgsfield MCP and approves a specific prompt (no personal or customer data), generate hero/banner visuals, then upload them through the admin image field. Skip otherwise.
- [ ] **Step 3: Write failing tests:** `visibleKinds drops catalogue kinds when the store is closed`; `needsHiddenHeading is true without a hero`; `section anchor id is how-it-works for steps`.
- [ ] **Step 4: Run** → FAIL. **Step 5: Implement.** **Step 6: Run** → PASS; lint + check-types.
- [ ] **Step 7: Commit** `feat(web): homepage from content`.

### Task 10: Shop and product pages in the new storefront design

Added by the owner on 2026-12-07; started right away, ahead of Tasks 6–9.

**Goal:** the shop listing, category and product pages share the homepage's new look (owner's hero-ink band, `components/motion/` reveals, card treatment of `home-catalog.tsx`), so the storefront reads as one design.

**Files:** `apps/web/src/app/[lang]/(store)/shop/**`, the product route, and their components under `features/storefront` / `features/shop` (exact list fixed when the task starts). Builds on the owner's uncommitted motion and hero files without staging them.

- [ ] **Step 1:** Study the homepage design pieces (tokens, `Reveal`/`WordReveal`/`RevealGroup`, card styles) and the current shop/product components.
- [ ] **Step 2:** Shop and category pages: page header band, filters and product grid in the new style, staggered reveal on the grid.
- [ ] **Step 3:** Product page: gallery, buy box and details in the new style, reveal on scroll.
- [ ] **Step 4:** Motion uses transform/opacity only and is final-state under reduced motion; RTL mirrored; light + dark; no layout shift.
- [ ] **Step 5:** `pnpm --filter web test`, lint, check-types; browser check (AR/FR/EN, mobile 375 and desktop, light/dark).
- [ ] **Step 6: Commit** `feat(web): shop and product pages in the new design`.

### Task 11: Verification

- [ ] **Step 1:** `pnpm lint`, `pnpm check-types`, `pnpm --filter @nuvora/api test`, `pnpm --filter @nuvora/api test:e2e`, `pnpm --filter web test` → all green.
- [ ] **Step 2:** Browser pane (owner signs in themselves): admin → import current homepage, add a banner with an image, reorder, hide one, schedule one; edit the FAQ in AR/FR. Storefront: home and the six pages in AR/FR/EN, light/dark, mobile (375) and desktop; reduced motion emulated; console clean. Screenshots as proof.
- [ ] **Step 3:** Fix anything found (commit per fix), report; no push.
