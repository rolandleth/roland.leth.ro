# Rolling History — last 30 days (through 2026-11-24)

## Themes

- **Cron Jobs replaced by Vercel Schedules.** On 2026-11-10, `vercel.json`'s `crons` key was replaced by `schedules`: `ping` daily, `revalidate-scheduled` hourly (vs. Cron Jobs' once-daily ±59min on Hobby), cutting scheduled-post latency from up to ~25h to ~75min. `WINDOW_HOURS` dropped 50 → 4 to match Schedules' 15-minute jitter (2 × interval for a missed/late run, plus jitter, plus 1h DST on a self-hosted deploy, rounded up — also equal to the test's 4 × interval ceiling). Both cron routes now require `requestMethod: "GET"` since path schedules default to POST (Cron Jobs were GET-only). Rejected: a 15-minute cadence (~58% of the beta run cap, unneeded precision) and private function targets (`schedule/v1beta` plus a new dependency). [source](dev-journal/2026-11-10.md)

## Timeline

- **2026-11-10** — Comments outside the cron route, `windowInvariant.test.ts` and `.claude/CLAUDE.md` now say "scheduled-content run" instead of "daily cron" so a future cadence change can't make them wrong; `windowInvariant.test.ts` also asserts no `crons` key survives and every schedule uses GET. [source](dev-journal/2026-11-10.md)
- **2026-11-10** — Roland ran `prisma generate` after schema comment edits, catching up an older `palette` comment that had never been regenerated — the checked-in Prisma client embeds `schema.prisma`'s text verbatim, comments included, and the build doesn't run `prisma generate`. [source](dev-journal/2026-11-10.md)
