# Rolling History — last 90 days (through 2026-12-21)

## Themes

- **Admin write-path hardening, two full-codebase reviews (Sept)** — the 09-17 review's fixes (slug normalization, description-field gating, a majority-rule prune guard) landed 09-23; a second full-codebase review on 09-26 (121 issues, 30 missing tests) drove slug freezing for posts/projects, CSRF defense (`refuseCrossSiteWrite` inside `requireAdmin`), an unsaved-changes guard and an upload race fix, each with its own follow-up fix session through 09-29 (login's own CSRF/content-type checks, a one-CLI-contract pass over every import script, an AVIF-vs-HEIC sniffing bug). [2026-09-23](dev-journal/2026-09-23.md) … [2026-09-29](dev-journal/2026-09-29.md)
- **Project placement and product-page consolidation (October)** — started 10-02 with the own-apps product page, then 10-03 replaced `isFeatured`×`isOwnApp` with independent `prominence`/`pageLayout`/`isDiscontinued`/`isOwnApp` fields; 10-11 added a `ProjectStatus` enum; 10-19/10-20 folded four duplicated store-row implementations into one shared `StoreLinks` component. Each step kept the previous model's data additive, no destructive schema changes. [2026-10-02](dev-journal/2026-10-02.md), [2026-10-19](dev-journal/2026-10-19.md)
- **Legal pages: typed dates, sitemap coverage, copy accuracy (October)** — 10-11/10-15/10-17 built Digest's privacy/terms pages and relocated its medical disclaimer from hero to FAQ; 10-19/10-20 generalized this into a typed `LegalPagePath` system with all legal pages added to the sitemap. [2026-10-19](dev-journal/2026-10-19.md), [2026-10-20](dev-journal/2026-10-20.md)
- **Post media (video) pipeline shipped but unverified against real Blob (Oct 3–5)** — the full pipeline (image-syntax video markdown, browser-to-Blob signed upload, importer media upload, delete-time cleanup) merged into `release` on 10-05 ahead of any real Blob call; the "first real run" thread was still unstarted at month-end. [2026-10-03](dev-journal/2026-10-03.md), [2026-10-05](dev-journal/2026-10-05.md)
- **Digest medical-device pivot reflected on the site (Oct 11–17)** — the Medical-Claims & Liability review drove `ProjectStatus.comingSoon` for Digest while copy caught up; 10-15 rebuilt the product page word-for-word from the journal-only copy, and 10-17 moved the disclaimer into an FAQ answer once the hero no longer made a claim to pair it with. [2026-10-11](dev-journal/2026-10-11.md), [2026-10-17](dev-journal/2026-10-17.md)
- **Vercel Schedules replaces Cron Jobs (2026-11-10)** — Hobby's Cron Jobs ran at most once a day, so scheduled posts waited up to ~25h; moved both `/api/cron` routes to Vercel Schedules (hourly for `revalidate-scheduled`, daily for `ping`), cut `WINDOW_HOURS` 50→4 to match. Rollout unverified at month-end: confirming the schedules exist and run on Vercel after deploy was still open. [2026-11-10](dev-journal/2026-11-10.md)

## Decisions of note

- **2026-09-23 — Production credentials live in `.env`** (confirmed by Roland); `SCRIPT_CREDENTIALS_HINT` names the file and the `vercel env pull --environment=production` path. [source](dev-journal/2026-09-23.md)
- **2026-09-26 — Slugs are authored and frozen for projects and posts** — chosen over "editable with cascade to guides/topics" and over "only refuse cross-date matches"; create schemas require `canonicalSlug`, update schemas have no slug field. [source](dev-journal/2026-09-26.md)
- **2026-09-27 — CSRF check inside `requireAdmin(request, tag)`** — every write handler already calls it; session check runs first so a bypass attempt still logs as one; `parseJsonBody` requiring `application/json` is a second layer. [source](dev-journal/2026-09-27.md)
- **2026-09-29 — `mif1` counts as AVIF only with `avif`/`avis` among the compatible brands** — rejected dropping `mif1` entirely, which would refuse AVIFs from encoders that write it as the major brand. [source](dev-journal/2026-09-29.md)
- **2026-10-03 — Video storage: Vercel Blob, 20 MiB cap per video**; admin upload goes browser-to-Blob via a signing-only route, rejecting the SDK's `handleUpload` pair (which lets the client author the key). [source](dev-journal/2026-10-03.md)
- **2026-10-11 — `ProjectStatus` enum (comingSoon/live/discontinued) replaces `isDiscontinued`** — rejected an `isComingSoon` boolean that would allow a both-true row. [source](dev-journal/2026-10-11.md)
- **2026-10-19 — Every legal page speaks as "we"**, including the site's own `/privacy`; `contactPronoun` removed. [source](dev-journal/2026-10-19.md)
- **2026-10-20 — Legal dates typed as `yyyy-MM-dd` in one list** (`LEGAL_PAGE_LAST_UPDATED`); the layout takes a page `path`, not a raw date, so a page can't render without a list entry. [source](dev-journal/2026-10-20.md)
- **2026-11-10 — Vercel Schedules over Cron Jobs** — chosen for hourly runs and kept run history (Hobby keeps function logs only 1h); rejected a 15-minute cadence and private function targets. [source](dev-journal/2026-11-10.md)
- **2026-11-10 — `WINDOW_HOURS` 50 → 4** — same formula (2× interval for a missed/late run + jitter + 1h DST) applied to Schedules' 15-minute jitter. [source](dev-journal/2026-11-10.md)

## Incidents of note

- **2026-09-23 — An imported post with a slug-emptying title (CJK) couldn't be saved from the edit form** — `postUpdateSchema` kept the title refinement after import had started accepting such titles; fixed with a PUT route test and a schema test. [source](dev-journal/2026-09-23.md)
- **2026-09-26 — Late image upload reverted edits** — async `handleFileChange` closed over a render-time list and wrote it back, dropping a concurrent title edit or reorder; fixed with functional, keyed updates. [source](dev-journal/2026-09-26.md)
- **2026-09-26 — `import-projects reckon -dry-run` ran a real import** — a single-dash typo became a folder filter; fixed by `parseCliArgs` requiring known flags. [source](dev-journal/2026-09-26.md)
- **2026-09-28 — Invalid loan-calculator fields had no red border** — two Tailwind utilities fused into one class that generated neither; fixed, with a class-token test. [source](dev-journal/2026-09-28.md)
- **2026-09-28 — Uploads stored under the client's extension** — `put` got no `contentType`, so the Blob SDK kept the uploader's original filename extension; fixed with a sniffed type. [source](dev-journal/2026-09-28.md)
- **2026-09-29 — HEIC accepted as AVIF** — `detectImageMime` treated major brand `mif1` as AVIF with no compatible-brand check; files were stored as `.avif` and couldn't render. Fixed; the old test that pinned `mif1` as valid had been protecting the gap. [source](dev-journal/2026-09-29.md)
- **2026-10-09 — Preview favoured discontinued projects** — the pick ran after the platform regroup, pushing discontinued iOS ahead of live Web; fixed by picking before grouping. [source](dev-journal/2026-10-09.md)
- **2026-10-19 — Plans-with-no-offers rendered priceless cards under "US prices"** — `[].every(...)` was vacuously true; `pricingFor` now returns null with no offers. [source](dev-journal/2026-10-19.md)

## Timeline

- **2026-09-23** — `uploadPruneRun.ts` extracted so the prune script's steps are store/rows/logger-injected and the script itself stays a thin shell. [source](dev-journal/2026-09-23.md)
- **2026-09-26** — Loan calculator validates per field (`parseLoanField` + `LOAN_FIELD_RULES`), results stay on last valid values rather than silently clamping. [source](dev-journal/2026-09-26.md)
- **2026-09-27** — Saves return to the remembered list via `sessionStorage`; `isSubmitting` fixed to stay true through the navigation gap after a successful save. [source](dev-journal/2026-09-27.md)
- **2026-09-28** — Guard disarm after a successful save (`hasSucceeded`) stops a false "unsaved changes" prompt between save and list render. [source](dev-journal/2026-09-28.md)
- **2026-09-29** — One `CliSpec` per import script feeds `parseScriptArgs` and a derived `Usage:` line, reversing 09-28's "each script keeps its own positional check". [source](dev-journal/2026-09-29.md)
- **2026-10-02** — Best-value badge (`isBestValue`, at most one per plan); one shared Framer `CollapsiblePanel` for FAQ/More-projects motion. [source](dev-journal/2026-10-02.md)
- **2026-10-03** — Importer media does two-pass planning (preview bodies, then stored bodies) to decide what to upload. [source](dev-journal/2026-10-03.md)
- **2026-10-09** — Shared-element slide between two always-rendered layers driven by one Framer `progress` MotionValue. [source](dev-journal/2026-10-09.md)
- **2026-10-15** — Digest product page rebuilt word-for-word from the journal-only copy; `/privacy/digest` built like Reckon's page. [source](dev-journal/2026-10-15.md)
- **2026-10-17** — Non-live project status renders in the store-button slot across hero/pricing/closing/`AppTile`. [source](dev-journal/2026-10-17.md)
- **2026-10-19** — Hero rises without fading (owner's pick for LCP); plans/offers travel together in a partial PUT. [source](dev-journal/2026-10-19.md)
- **2026-11-10** — Path schedules default to POST; every `/api/cron` route now explicitly sets `requestMethod: "GET"`. [source](dev-journal/2026-11-10.md)

<!-- end -->
