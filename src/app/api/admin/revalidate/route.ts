import { NextResponse } from "next/server"
import { z } from "zod"
import { parseJsonBody } from "@/lib/api/apiErrors"
import { requireAdmin } from "@/lib/api/requireAdmin"
import { prisma } from "@/lib/db/db"
import { revalidateGuideSlugs } from "@/lib/db/guideRevalidation"
import { revalidateAllGuides } from "@/lib/db/guides"
import { expirePost, revalidateAllPosts } from "@/lib/db/posts"
import { expireProject, revalidateAllProjects } from "@/lib/db/projects"
import { isValidSection } from "@/lib/db/sections"

const TAG = "[api:admin:revalidate]"

// Session-gated by `src/proxy.ts` (every `/api/admin/*` request needs a valid
// JWT cookie). Companion to the import scripts: a direct-Prisma script write
// can't bust `unstable_cache` tags, so the admin pastes the slugs the script
// reports here to refresh exactly those pages. `"all"` is the sledgehammer
// fallback (every detail page of that type); an array is the precise path —
// posts as `section/slug`, projects as bare slugs.
//
// The two differ in more than reach. A named page is dropped at once, so naming
// one that was removed clears it. `"all"` only marks pages stale, so a removed
// page that is still cached survives it: dropping every page together would
// leave the whole site with no old copies to serve if the database fails.
const bodySchema = z
	.object({
		posts: z.union([z.literal("all"), z.array(z.string().min(1))]).optional(),
		projects: z
			.union([z.literal("all"), z.array(z.string().min(1))])
			.optional(),
		guides: z.union([z.literal("all"), z.array(z.string().min(1))]).optional(),
	})
	.refine(
		(value) =>
			value.posts !== undefined ||
			value.projects !== undefined ||
			value.guides !== undefined,
		{
			message: "Provide `posts`, `projects`, and/or `guides`",
		}
	)

type Selection = "all" | string[]
type ResourceKey = "posts" | "projects" | "guides"

/** Entries a batch declined to bust, with the reason the panel renders verbatim. */
interface SkippedEntries {
	entries: string[]
	reason: string
}

/**
 * What a batch actually did, echoed back to the panel. `skipped` names the
 * entries that were NOT busted and WHY — reporting them is the point of this
 * shape: silently dropping an entry while returning a bare success is how the
 * 2026-07 stale-404 stayed undiagnosable, with the panel showing "revalidated"
 * while nothing had been busted. The reason travels with the resource that
 * produced it so the panel never has to hard-code which resource can skip.
 */
interface Outcome {
	applied: "all" | string[]
	skipped: SkippedEntries | null
	/**
	 * Applied entries no row has. Their pages are dropped all the same, since
	 * naming a deleted page is how it gets cleared, but a typo looks identical, so
	 * the panel has to say it.
	 */
	unmatched: string[]
}

async function applyPostsRevalidation(posts: Selection): Promise<Outcome> {
	if (posts === "all") {
		revalidateAllPosts()

		return { applied: "all", skipped: null, unmatched: [] }
	}

	const applied: string[] = []
	const skipped: string[] = []

	for (const entry of posts) {
		// Entries are exactly `section/slug` — two segments, a known section, a
		// non-empty slug. A slug can't contain `/` (`createSlug` whitelists
		// `[a-z0-9-]`), so more than two segments is malformed, not a nested slug.
		const parts = entry.split("/")

		if (parts.length === 2 && isValidSection(parts[0]) && parts[1]) {
			expirePost({ section: parts[0], slug: parts[1] })
			applied.push(entry)
		} else {
			skipped.push(entry)
		}
	}

	return {
		applied,
		skipped:
			skipped.length > 0
				? { entries: skipped, reason: "post entries must be section/slug" }
				: null,
		unmatched: await findUnmatched(applied, async () => {
			const rows = await prisma.post.findMany({
				where: { slug: { in: applied.map((entry) => entry.split("/")[1]) } },
				select: { section: true, slug: true },
			})

			return rows.map((row) => `${row.section}/${row.slug}`)
		}),
	}
}

async function applyProjectsRevalidation(
	projects: Selection
): Promise<Outcome> {
	if (projects === "all") {
		revalidateAllProjects()

		return { applied: "all", skipped: null, unmatched: [] }
	}

	for (const slug of projects) {
		expireProject(slug)
	}

	return {
		applied: projects,
		skipped: null,
		unmatched: await findUnmatched(projects, async () => {
			const rows = await prisma.project.findMany({
				where: { slug: { in: projects } },
				select: { slug: true },
			})

			return rows.map((row) => row.slug)
		}),
	}
}

/**
 * The entries no stored row matches. A failed lookup only costs the warning: the
 * pages are already dropped, so it's logged and not reported as a failure.
 */
async function findUnmatched(
	entries: string[],
	loadStored: () => Promise<string[]>
): Promise<string[]> {
	if (entries.length === 0) {
		return []
	}

	try {
		const stored = new Set(await loadStored())

		return entries.filter((entry) => !stored.has(entry))
	} catch (error) {
		// eslint-disable-next-line no-console
		console.warn(`${TAG} couldn't check which entries exist`, error)

		return []
	}
}

async function applyGuidesRevalidation(guides: Selection): Promise<Outcome> {
	if (guides === "all") {
		revalidateAllGuides()

		return { applied: "all", skipped: null, unmatched: [] }
	}

	// Busts each slug's detail page and, for any slug that is a guide, its parent
	// topic hub (whose list would otherwise serve the guide's old title/summary).
	const guideSlugs = await revalidateGuideSlugs(guides)

	return {
		applied: guides,
		skipped: null,
		unmatched: await findUnmatched(guides, async () => {
			const topics = await prisma.guideTopic.findMany({
				where: { slug: { in: guides } },
				select: { slug: true },
			})

			return [...guideSlugs, ...topics.map((topic) => topic.slug)]
		}),
	}
}

/** Collapses applied arrays to counts so a big batch doesn't flood the log line. */
function summariseApplied(
	applied: Partial<Record<ResourceKey, Outcome["applied"]>>
): Record<string, string | number> {
	const summary: Record<string, string | number> = {}

	for (const [key, value] of Object.entries(applied)) {
		summary[key] = value === "all" ? "all" : value.length
	}

	return summary
}

function summariseSkipped(
	skipped: Partial<Record<ResourceKey, SkippedEntries>>
): Record<string, number> {
	const summary: Record<string, number> = {}

	for (const [key, value] of Object.entries(skipped)) {
		summary[key] = value.entries.length
	}

	return summary
}

export async function POST(request: Request): Promise<NextResponse> {
	const unauthorized = await requireAdmin(request, TAG)

	if (unauthorized) {
		return unauthorized
	}

	const parsed = await parseJsonBody(request, bodySchema, TAG)

	if (parsed instanceof NextResponse) {
		return parsed
	}

	const { posts, projects, guides } = parsed
	const applied: Partial<Record<ResourceKey, Outcome["applied"]>> = {}
	const skipped: Partial<Record<ResourceKey, SkippedEntries>> = {}
	const unmatched: Partial<Record<ResourceKey, string[]>> = {}
	const errors: Partial<Record<ResourceKey, string>> = {}

	// Each resource is busted independently: `revalidateTag` isn't transactional,
	// so if one resource throws (e.g. resolving guide parent hubs hits the DB and
	// fails) the buckets that already succeeded must still be reported. A bare 500
	// that discards them would send the operator back to retry and double-bust.
	async function runResource(
		key: ResourceKey,
		run: () => Outcome | Promise<Outcome>
	): Promise<void> {
		try {
			const outcome = await run()
			applied[key] = outcome.applied

			if (outcome.skipped != null) {
				skipped[key] = outcome.skipped
			}

			if (outcome.unmatched.length > 0) {
				unmatched[key] = outcome.unmatched
			}
		} catch (error) {
			// Generic message to the client (admin-only, but no reason to echo DB
			// internals); the full error goes to the server log for diagnosis.
			errors[key] = "revalidation failed"
			// eslint-disable-next-line no-console
			console.error(`${TAG} ${key} revalidation failed`, error)
		}
	}

	if (posts !== undefined) {
		await runResource("posts", () => applyPostsRevalidation(posts))
	}

	if (projects !== undefined) {
		await runResource("projects", () => applyProjectsRevalidation(projects))
	}

	if (guides !== undefined) {
		await runResource("guides", () => applyGuidesRevalidation(guides))
	}

	const hasErrors = Object.keys(errors).length > 0

	// Mirrors the keepalive route: a line so manual busts are distinguishable from
	// organic revalidation. Arrays are summarised to counts so a 500-slug "all"
	// batch doesn't dump every slug into one line.
	// eslint-disable-next-line no-console
	console.info(`${TAG} ${hasErrors ? "partial" : "success"}`, {
		applied: summariseApplied(applied),
		skipped: summariseSkipped(skipped),
		unmatched,
		errors: Object.keys(errors),
	})

	// `revalidateTag` is fire-and-forget: it marks tags stale for the NEXT read,
	// it does not await in-flight renders. A 200/207 here means "busts issued",
	// not "every reader now sees fresh data". 207 (Multi-Status) flags a partial
	// batch so the panel can surface the errored resource without discarding the
	// ones that landed.
	return NextResponse.json(
		{ ok: !hasErrors, applied, skipped, unmatched, errors },
		{ status: hasErrors ? 207 : 200 }
	)
}
