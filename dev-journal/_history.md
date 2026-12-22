# Rolling History — last 30 days (through 2026-12-22)

## Themes

- **Full codebase review and its first five fixes** — `code-reviews/codebase-2026-12-22.md` found 1 High and 14 Medium issues, code only (the live site and the writing were out of scope). The High one and four Medium ones were fixed the same day and merged into `release`, tested with fakes only and not checked in a browser or on Vercel. [source](dev-journal/2026-12-22.md)
- **Removed pages and the Next data cache** — `revalidateTag(tag, "max")` marks an entry stale; when the rebuild finds no row and throws, `unstable_cache` returns the old value, so deleted and unpublished pages stayed up. Removals, moves and pages named in the Revalidate panel now use `{ expire: 0 }`; ordinary edits keep `"max"`, so a database error still shows the old copy. Rejected: expiring on every save, and a cached "missing" marker. `nextCacheMemoFactory` had no stale state and hid the bug; it now follows Next's rules, including that a later `"max"` undoes an `{ expire: 0 }` no read has acted on. [source](dev-journal/2026-12-22.md)
- **One Blob store for development and production** — the import sweeps, admin deletes and `blob:prune-uploads` trusted whichever database was connected, so a local run could delete images production uses. `isLocalDatabaseUrl` (`src/lib/db/databaseUrl.ts`) now stops every delete while the database is on this machine, and an unset or unreadable `DATABASE_URL` counts as local. Rejected: naming the production database in a setting, and a separate development store. [source](dev-journal/2026-12-22.md)

## Timeline

- **2026-12-22** — `?page=1` redirect loop fixed: the query rule in `legacyRoutes.ts` matches page 2 onward, and the test that pinned the old rule order is gone. [source](dev-journal/2026-12-22.md)
- **2026-12-22** — Footer year follows the visitor's clock: production React doesn't patch text under a suppressed hydration mismatch, so prerendered pages would have shown 2026 into January. [source](dev-journal/2026-12-22.md)
- **2026-12-22** — `HashHistorySync` in the root layout makes Back work after an in-page hash link, because Next's router ignores the history entries plain hash anchors create. [source](dev-journal/2026-12-22.md)
- **2026-12-22** — Learned: Vitest reads `--silent src/…` as the flag's value (`--silent=true` works), and the test environment's `DATABASE_URL` is local, so a test that expects a Blob delete stubs a remote one. [source](dev-journal/2026-12-22.md)

<!-- end -->
