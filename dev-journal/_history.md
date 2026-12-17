# Rolling History — last 30 days (through 2026-12-07)

## Themes

- **Vercel Schedules replaces Cron Jobs** — Hobby's Cron Jobs ran at most once a day, stranding scheduled posts up to ~25h; both `/api/cron` routes moved to Vercel Schedules (hourly for `revalidate-scheduled`, daily for `ping`), `WINDOW_HOURS` cut 50→4 to match the new 15-minute jitter (2× interval for a missed run, plus jitter, plus 1h DST), and comments reworded to be cadence-agnostic so a future cadence change can't make them wrong. Rejected a 15-minute cadence (~58% of the beta run cap, unneeded precision) and private function targets (a new `@vercel/schedules` dependency). Rollout is unverified at window's end — confirming the schedules exist and run on Vercel after deploy is still open. [source](dev-journal/2026-11-10.md)

## Timeline

- **2026-11-10** — `vercel.json`: `crons` key replaced by `schedules` (`ping` daily, `revalidate-scheduled` hourly, both `requestMethod: "GET"`); `windowInvariant.test.ts` updated to parse hourly expressions with 15-minute jitter and assert no leftover `crons` key. [source](dev-journal/2026-11-10.md)
- **2026-11-10** — `prisma generate` rerun after schema comment edits, which also caught up an older `palette` comment that had never been regenerated. [source](dev-journal/2026-11-10.md)
- **2026-11-10** — Learned: Vercel path schedules default to POST (Cron Jobs were GET-only), so a schedule without explicit `requestMethod: "GET"` 405s a GET-only route handler on every run. [source](dev-journal/2026-11-10.md)
- **2026-11-10** — Learned: the checked-in Prisma client (`src/generated/prisma/internal/class.ts`) embeds `schema.prisma` text verbatim, comments included, and the build doesn't run `prisma generate` — a comment-only schema edit drifts rather than breaks, until the next regenerate. [source](dev-journal/2026-11-10.md)

<!-- end -->
