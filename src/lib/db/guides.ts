import { revalidateTag, unstable_cache } from "next/cache"
import { cache } from "react"
import { createBoundedWrapperCache } from "@/lib/db/boundedCache"
import {
	detailRevalidationProfile,
	wrapNullableDetail,
	type CachedDate,
} from "@/lib/db/cacheMiss"
import { prisma } from "@/lib/db/db"
import {
	compareGuides,
	guideOrder,
	isScheduledGuide,
	liveGuides,
} from "@/lib/db/guideMappers"
import { PAGE_SIZE } from "@/lib/utils/pagination"

// Publish state gates only the entity it sits on. A guide is listed iff
// `guide.published`; it's *grouped* iff its topic exists and is published.
// Unpublishing a topic therefore hides the hub page and dissolves the grouping,
// but its guides stay live, listed (as ungrouped), and in the sitemap — they
// each carry their own `published` flag and unpublishing the hub was never a
// statement about them. The alternative (topic state cascading to guides) would
// silently deindex live pages, which is the one outcome an SEO surface can't
// afford.
//
// Scheduling works exactly as it does for posts: `published: true` with a future
// `publishedAt` means "in the database, not yet live". The filter is applied at
// READ time, on rows the cache already holds, never inside the cached function —
// so the date is checked again on every render, including one an unrelated tag
// bust triggers. Capturing `now` inside the cache would freeze the comparison at
// fill time, and such a render would keep hiding the guide.
//
// A render is still what surfaces it, and nothing renders at the moment the date
// passes: every public guide route is static. The scheduled-content run
// (`/api/cron/revalidate-scheduled`) busts the aggregate, the due guide's detail
// page and its topic hub. The read-time filter does not make those busts
// optional.
//
// Topics don't schedule: they have no `publishedAt` (a hub is a landing page,
// not a dated piece), so a published topic is live immediately. Its guide list
// still hides the scheduled ones.

export interface GuideListItem {
	id: number
	slug: string
	title: string
	description: string
	projectSlug: string | null
	sortOrder: number
	readingTime: string | null
	publishedAt: CachedDate | null
	updatedAt: CachedDate
}

export interface GuideTopicSummary {
	id: number
	slug: string
	title: string
	shortDescription: string
	projectSlug: string | null
	updatedAt: CachedDate
}

export interface GuideTopicWithGuides extends GuideTopicSummary {
	guides: GuideListItem[]
}

export interface GuidesOverview {
	topics: GuideTopicWithGuides[]
	ungrouped: GuideListItem[]
}

export interface GuideDetail {
	id: number
	slug: string
	title: string
	description: string
	body: string
	projectSlug: string | null
	readingTime: string | null
	publishedAt: CachedDate | null
	updatedAt: CachedDate
	/** The parent hub, or null when ungrouped OR when the topic is unpublished (its page would 404). */
	topic: { slug: string; title: string } | null
}

export interface GuideTopicDetail {
	id: number
	slug: string
	title: string
	shortDescription: string
	description: string
	projectSlug: string | null
	updatedAt: CachedDate
	guides: GuideListItem[]
}

const guideListItemSelect = {
	id: true,
	slug: true,
	title: true,
	description: true,
	projectSlug: true,
	sortOrder: true,
	readingTime: true,
	// Carried on list rows so every surface can apply the read-time scheduling
	// filter without a second query.
	publishedAt: true,
	updatedAt: true,
} as const

const guideTopicSummarySelect = {
	id: true,
	slug: true,
	title: true,
	shortDescription: true,
	projectSlug: true,
	updatedAt: true,
} as const

/** The overview's guide rows: the list fields plus the topic they group under. */
const guideOverviewItemSelect = {
	...guideListItemSelect,
	topicId: true,
} as const

/**
 * The overview cache key's shape part. `unstable_cache` keys on its callback's
 * source and the key parts, and the callback names its selects rather than
 * spelling them out, so a change to either would otherwise keep the key and
 * serve rows from older code to newer code that expects more (what
 * `wrapNullableDetail`'s `shape` prevents on the detail pages).
 */
const GUIDES_OVERVIEW_SHAPE = JSON.stringify({
	topics: guideTopicSummarySelect,
	guides: guideOverviewItemSelect,
})

/** Also the detail cache key's shape part; see `wrapNullableDetail`. */
const guideDetailSelect = {
	id: true,
	slug: true,
	title: true,
	description: true,
	body: true,
	projectSlug: true,
	readingTime: true,
	publishedAt: true,
	updatedAt: true,
	topic: {
		select: { slug: true, title: true, published: true },
	},
} as const

/** Also the detail cache key's shape part; see `wrapNullableDetail`. */
const guideTopicDetailSelect = {
	id: true,
	slug: true,
	title: true,
	shortDescription: true,
	description: true,
	projectSlug: true,
	updatedAt: true,
	guides: {
		where: { published: true },
		select: guideListItemSelect,
		orderBy: guideOrder,
	},
} as const

// #region Aggregates

/**
 * Aggregate tag on the guides-overview cache, busted by any guide or topic
 * mutation. Single-sourced so the cache-side tag and the revalidation-side bust
 * can't drift.
 */
const GUIDES_TAG = "guides"

/**
 * Every published topic, and every published guide with its `topicId`, in one
 * cached payload. Grouping happens at read time in `getGuidesOverview` so the
 * `/guides` index, `llms.txt`, the sitemap, and the project-page guides section
 * all share a single cache entry and a single invalidation tag.
 */
const guidesOverviewCache = unstable_cache(
	async () => {
		const [topics, guides] = await Promise.all([
			prisma.guideTopic.findMany({
				where: { published: true },
				select: guideTopicSummarySelect,
				orderBy: { title: "asc" },
			}),
			prisma.guide.findMany({
				where: { published: true },
				select: guideOverviewItemSelect,
				orderBy: guideOrder,
			}),
		])

		return { topics, guides }
	},
	["guides-overview", GUIDES_OVERVIEW_SHAPE],
	{ tags: [GUIDES_TAG] }
)

/**
 * Published topics (each with its published guides) plus the ungrouped
 * remainder — guides with no topic, or whose topic is unpublished (see the
 * publish-state note at the top of this file). Scheduled guides are filtered
 * out here, at read time, so every render checks the date again; the render
 * after a guide comes due is the cron's `GUIDES_TAG` bust (see the scheduling
 * note at the top of this file).
 *
 * simplified: groups the full guide set in memory rather than querying per
 * topic. Correct and cheap at tens of guides; if this grows into the hundreds,
 * split it into scoped queries before the payload size becomes the problem.
 */
export async function getGuidesOverview(): Promise<GuidesOverview> {
	const { topics, guides } = await guidesOverviewCache()
	// Built up-front from `topics` so the single guide loop can route a guide with
	// no published topic straight to `ungrouped`, rather than grouping everything
	// and then re-walking the map to rescue orphans.
	const publishedTopicIds = new Set(topics.map((topic) => topic.id))
	const byTopicId = new Map<number, GuideListItem[]>()
	const ungrouped: GuideListItem[] = []

	for (const { topicId, ...guide } of liveGuides(guides)) {
		// No topic, or a topic that didn't come back published (unpublished between
		// the guide's write and now) → ungrouped, so it stays listed somewhere
		// rather than vanishing from every listing at once.
		if (topicId == null || !publishedTopicIds.has(topicId)) {
			ungrouped.push(guide)
			continue
		}

		const existing = byTopicId.get(topicId)

		if (existing == null) {
			byTopicId.set(topicId, [guide])
		} else {
			existing.push(guide)
		}
	}

	const grouped: GuideTopicWithGuides[] = topics.map((topic) => ({
		...topic,
		guides: byTopicId.get(topic.id) ?? [],
	}))

	ungrouped.sort(compareGuides)

	return { topics: grouped, ungrouped }
}

/** Every published guide in an overview, grouped or not — the sitemap/llms.txt set. */
export function allGuides(overview: GuidesOverview): GuideListItem[] {
	return [
		...overview.topics.flatMap((topic) => topic.guides),
		...overview.ungrouped,
	]
}

/**
 * The topics and ungrouped guides attached to one project, for the guides
 * section on its detail page. Filters the shared overview rather than issuing
 * its own query — same volume reasoning as `getGuidesOverview`, and it keeps
 * the project page on the single `guides` tag.
 */
export async function getGuidesForProject(
	projectSlug: string
): Promise<GuidesOverview> {
	const { topics, ungrouped } = await getGuidesOverview()

	return {
		topics: topics.filter((topic) => topic.projectSlug === projectSlug),
		ungrouped: ungrouped.filter((guide) => guide.projectSlug === projectSlug),
	}
}

// #endregion

// #region Detail pages

/**
 * Single sources for the per-guide and per-topic detail tags, shared by the
 * `unstable_cache` wrappers below and the revalidation helpers at the bottom of
 * this file. If a wrapper and its buster ever drift, targeted busts stop
 * reaching existing entries and a stale page (or stale 404) survives every
 * per-slug revalidation — the failure class behind the 2026-07 stale-404
 * incident.
 *
 * Guides and topics share the `slug` namespace only across tables, not within
 * one — so the two tag prefixes must not overlap either. A bare `guide-${slug}`
 * for guides would make a guide slugged `topic-foo` collide with the topic
 * slugged `foo` (both `guide-topic-foo`), so busting one would silently bust the
 * other. The distinct `guide-detail-` / `guide-topic-` prefixes keep them apart.
 */
function guideTag(slug: string): string {
	return `guide-detail-${slug}`
}

function guideTopicTag(slug: string): string {
	return `guide-topic-${slug}`
}

/** Rides on every guide/topic detail wrapper; busted only by `revalidateAllGuides`. */
const GUIDE_PAGES_TAG = "guide-pages"

// One cache wrapper per slug, built lazily and reused, so each page keeps its
// own revalidation tag without paying "new wrapper per call". Bounded so 404
// probes against arbitrary slugs can't grow the map without limit — same
// pattern as `getPostBySlug` / `getProjectBySlug`.
const guideBySlugWrappers =
	createBoundedWrapperCache<() => Promise<GuideDetail>>()

export async function getGuideBySlug(
	slug: string
): Promise<GuideDetail | null> {
	const guide = await wrapNullableDetail(
		guideBySlugWrappers,
		slug,
		async () => {
			// `findFirst`, not `findUnique`, so `published: true` is enforced at
			// the query boundary and the canonical URL can't serve a draft.
			const row = await prisma.guide.findFirst({
				where: { slug, published: true },
				select: guideDetailSelect,
			})

			if (row == null) {
				return null
			}

			const { topic, ...guide } = row

			// Drop the parent link when the hub isn't live — rendering it would
			// point a published page at a 404.
			return {
				...guide,
				topic:
					topic?.published === true
						? { slug: topic.slug, title: topic.title }
						: null,
			}
		},
		[guideTag(slug)],
		[guideTag(slug), GUIDE_PAGES_TAG],
		guideDetailSelect
	)

	if (guide == null) {
		return null
	}

	// Applied to the cached row rather than in the query, so every render checks
	// the date again, and the canonical URL 404s until it passes — never a page
	// ahead of its date. The route is static and pins that 404, so the render
	// that lets the guide through is the cron's detail bust
	// (`revalidateGuideDetails`), not the date passing.
	return isScheduledGuide(guide.publishedAt, new Date()) ? null : guide
}

const guideTopicBySlugWrappers =
	createBoundedWrapperCache<() => Promise<GuideTopicDetail>>()

export async function getGuideTopicBySlug(
	slug: string
): Promise<GuideTopicDetail | null> {
	const topic = await wrapNullableDetail(
		guideTopicBySlugWrappers,
		slug,
		() =>
			prisma.guideTopic.findFirst({
				where: { slug, published: true },
				select: guideTopicDetailSelect,
			}),
		[guideTopicTag(slug)],
		[guideTopicTag(slug), GUIDE_PAGES_TAG],
		guideTopicDetailSelect
	)

	if (topic == null) {
		return null
	}

	// The hub itself has no date to schedule against; its list still hides
	// guides whose date hasn't arrived. Read-time, same as everywhere else, so the
	// hub page has to regenerate when one comes due: the scheduled cron busts this
	// entry's `guide-topic-{slug}` tag for every due guide in the topic
	// (`revalidateGuideTopicHubs`).
	return {
		...topic,
		guides: liveGuides(topic.guides),
	}
}

/**
 * Request-scoped dedupe so `generateMetadata` and the page body share one DB
 * hit per render.
 */
export const loadGuide = cache(async (slug: string) => getGuideBySlug(slug))

export const loadGuideTopic = cache(async (slug: string) =>
	getGuideTopicBySlug(slug)
)

// #endregion

// #region Slug uniqueness

// `findSlugOwner` lives in the Next-free `guideValidation` module so the import
// script can reuse it without dragging in `next/cache`; re-exported here to keep
// the `@/lib/db/guides` import surface whole for the admin routes.
export {
	describeGuideRefProblem,
	describeTopicRefProblem,
	findSlugOwner,
	type SlugOwner,
} from "./guideValidation"

// #endregion

// #region Admin

export const loadGuideForAdmin = cache(async (id: number) =>
	prisma.guide.findUnique({ where: { id } })
)

export const loadGuideTopicForAdmin = cache(async (id: number) =>
	prisma.guideTopic.findUnique({ where: { id } })
)

export interface AdminGuideListItem extends GuideListItem {
	published: boolean
	topic: { slug: string; title: string } | null
}

export interface AdminGuideListResult {
	guides: AdminGuideListItem[]
	totalCount: number
	totalPages: number
}

/**
 * Guides for the admin dashboard: all of them, drafts included, uncached so
 * edits surface immediately. When `query` is non-empty, matches title OR body
 * case-insensitively (mirrors `listPostsForAdmin`).
 */
export async function listGuidesForAdmin({
	query,
	page,
}: {
	query?: string
	page: number
}): Promise<AdminGuideListResult> {
	const term = query?.trim() ?? ""
	const where =
		term.length > 0
			? {
					OR: [
						{ title: { contains: term, mode: "insensitive" as const } },
						{ body: { contains: term, mode: "insensitive" as const } },
					],
				}
			: {}

	const [guides, totalCount] = await Promise.all([
		prisma.guide.findMany({
			where,
			select: {
				...guideListItemSelect,
				published: true,
				topic: { select: { slug: true, title: true } },
			},
			orderBy: guideOrder,
			skip: (page - 1) * PAGE_SIZE,
			take: PAGE_SIZE,
		}),
		prisma.guide.count({ where }),
	])

	return {
		guides,
		totalCount,
		totalPages: Math.ceil(totalCount / PAGE_SIZE),
	}
}

export interface AdminGuideTopicListItem extends GuideTopicSummary {
	published: boolean
	guideCount: number
}

/**
 * Topics for the admin dashboard, drafts included and uncached. Carries
 * `guideCount` so the delete affordance can warn before hitting the `Restrict`
 * FK — a topic with guides can't be deleted, and finding that out via a 500
 * would be a poor trade for one `_count`.
 */
export async function listGuideTopicsForAdmin(): Promise<
	AdminGuideTopicListItem[]
> {
	const topics = await prisma.guideTopic.findMany({
		select: {
			...guideTopicSummarySelect,
			published: true,
			_count: { select: { guides: true } },
		},
		orderBy: { title: "asc" },
	})

	return topics.map(({ _count, ...topic }) => ({
		...topic,
		guideCount: _count.guides,
	}))
}

/**
 * Topic list for the admin guide form's topic picker. Includes `published` so
 * the picker can flag draft topics — attaching a live guide to a draft hub is
 * allowed (the guide renders without the parent link until the hub goes live),
 * but the editor should see they're picking one that isn't live yet.
 */
export async function listGuideTopicOptions(): Promise<
	{
		id: number
		slug: string
		title: string
		projectSlug: string | null
		published: boolean
	}[]
> {
	return prisma.guideTopic.findMany({
		select: {
			id: true,
			slug: true,
			title: true,
			projectSlug: true,
			published: true,
		},
		orderBy: { title: "asc" },
	})
}

// #endregion

// #region Revalidation

/** Identifies one guide that came due, for targeted detail and hub busts. */
export interface GuideRef {
	slug: string
	/** The hub that lists it; null for an ungrouped guide. */
	topicSlug: string | null
}

/**
 * Published guides whose `publishedAt` fell inside `(windowStart, now]` — guides
 * that became live during the window with no mutation to hang a revalidation
 * off. The guide-side counterpart to `findPostsBecameLive`;
 * `/api/cron/revalidate-scheduled` checks both, since the sitemap spans them.
 *
 * Returns identities rather than a count for the same reason the post side does:
 * the length decides whether to bust, the identities let each due guide's own
 * detail tag and its hub's tag be busted. See `revalidateGuideDetails` and
 * `revalidateGuideTopicHubs`.
 *
 * `publishedAt` is a real `DateTime` column here, not a post's `yyyy-MM-dd-HHmm`
 * string, so this compares `Date`s directly. Guides with a null `publishedAt`
 * are never scheduled and so can never come due.
 *
 * Callers should pass a window WIDER than the cron interval: overlap costs one
 * redundant revalidation, a gap strands a guide until the next real mutation.
 *
 * `limit` bounds the result, same contract as `findPostsBecameLive`: the caller
 * asks for one row more than it will process individually and falls back to a
 * blanket bust when it gets it, so the bound never silently drops a guide.
 *
 * Selects the slug and the topic's slug, where the post side selects `section`
 * + `slug`: each side selects exactly the identity its busts need. A guide's
 * detail tag is keyed by slug alone (`guideTag`), and its topic hub lists it, so
 * the hub's tag has to go too (`revalidateGuideTopicHubs`).
 */
export async function findGuidesBecameLive(
	windowStart: Date,
	now: Date,
	limit: number
): Promise<GuideRef[]> {
	const guides = await prisma.guide.findMany({
		where: {
			published: true,
			publishedAt: { gt: windowStart, lte: now },
		},
		select: {
			slug: true,
			topic: { select: { slug: true, published: true } },
		},
		take: limit,
	})

	return guides.map((guide) => ({
		slug: guide.slug,
		// An unpublished topic has no hub page to refresh — `/guides/:topicSlug`
		// 404s — so reporting its slug would only bust a tag nothing renders. The
		// guide itself still surfaces: `getGuidesOverview` lists a guide under an
		// unpublished topic as ungrouped, which `GUIDES_TAG` covers.
		topicSlug: guide.topic?.published === true ? guide.topic.slug : null,
	}))
}

/**
 * Busts the shared aggregate: the `/guides` index, `llms.txt`, the sitemap, and
 * every project page's guides section. Every guide/topic mutation goes through
 * this, directly or via the helpers below.
 */
export function revalidateGuides(): void {
	revalidateTag(GUIDES_TAG, "max")
}

/**
 * Invalidates the detail entries for guides that just came due, without touching
 * siblings. The guide-side counterpart to `revalidatePostDetails`, and needed for
 * the same reason: `/guides/:slug` is prerendered with no time-based expiry, so a
 * request landing while a guide is still scheduled pins a 404 tagged
 * `guide-detail-{slug}` + `guide-pages` — neither of which `revalidateGuides`
 * busts. The guide then stayed 404 on its own URL after coming due, while the
 * aggregates that `GUIDES_TAG` covers listed it correctly.
 */
export function revalidateGuideDetails(guides: readonly GuideRef[]): void {
	for (const guide of guides) {
		revalidateTag(guideTag(guide.slug), "max")
	}
}

/**
 * Invalidates the topic hubs that list guides which just came due. A hub hides
 * scheduled guides when it renders, and its entry is tagged `guide-topic-{slug}`
 * + `guide-pages` — neither of which `revalidateGuides` or
 * `revalidateGuideDetails` busts — so without this a due guide reached `/guides`
 * and its own page but stayed missing from its hub. Ungrouped guides have no
 * hub to bust; two due guides in one topic bust it once.
 *
 * Hubs only, despite the plural: this is NOT `revalidateGuideTopic` in a loop.
 * That one also busts the aggregates and the topic's guide detail pages, which
 * a caller here has already covered — the cron busts `GUIDES_TAG` itself and
 * passes the same guides to `revalidateGuideDetails`. Reach for
 * `revalidateGuideTopic` when a topic's own publish state changed, and for this
 * when only its listing needs to catch up.
 *
 * Returns the hub slugs it busted, so a caller that logs them reports exactly
 * this set rather than working it out a second time.
 */
export function revalidateGuideTopicHubs(
	guides: readonly GuideRef[]
): string[] {
	const topicSlugs = new Set(
		guides.flatMap((guide) =>
			guide.topicSlug == null ? [] : [guide.topicSlug]
		)
	)

	for (const topicSlug of topicSlugs) {
		revalidateTag(guideTopicTag(topicSlug), "max")
	}

	return [...topicSlugs]
}

/** What a bust of one guide's or one topic's own page needs from its row. */
export interface GuidePageRef {
	slug: string
	published: boolean
}

/**
 * One guide's detail page plus the aggregates. Leaves sibling guide pages alone.
 *
 * For a row that was just written. An unpublished one has no page, so its old
 * copy is dropped at once. For a guide with no row to pass, use `expireGuide`.
 */
export function revalidateGuide(guide: GuidePageRef): void {
	revalidateTag(
		guideTag(guide.slug),
		detailRevalidationProfile(guide.published)
	)
	revalidateGuides()
}

/**
 * Drops one guide's detail page at once, plus the aggregates: for a deleted
 * guide, the URL a renamed one left, and a guide named in the Revalidate panel.
 * On a page that still exists, the next visit waits for the rebuild and has no
 * old copy to fall back on.
 */
export function expireGuide(slug: string): void {
	revalidateGuide({ slug, published: false })
}

/**
 * One topic's hub page plus the aggregates. `guides` are the guides in that
 * topic: their detail pages render the parent link, which appears or disappears
 * with the topic's publish state, so they have to be busted alongside the hub.
 * Callers pass the topic's current guides; an empty list is correct for a topic
 * with none.
 *
 * For a topic row that was just written, or whose list changed; an unpublished
 * one has no page, so its old copy is dropped at once. For a topic with no row
 * to pass, use `expireGuideTopic`. When only its listing is stale because a guide
 * inside it came due, `revalidateGuideTopicHubs` is the narrower one.
 */
export function revalidateGuideTopic(
	topic: GuidePageRef,
	guides: readonly GuidePageRef[] = []
): void {
	revalidateTag(
		guideTopicTag(topic.slug),
		detailRevalidationProfile(topic.published)
	)

	for (const guide of guides) {
		revalidateTag(
			guideTag(guide.slug),
			detailRevalidationProfile(guide.published)
		)
	}

	revalidateGuides()
}

/** `expireGuide`, for a topic's hub page. */
export function expireGuideTopic(slug: string): void {
	revalidateGuideTopic({ slug, published: false })
}

/**
 * Every guide and topic detail page (via the shared `guide-pages` tag, which
 * only this path busts) plus the aggregates. For the admin revalidate endpoint
 * after a script import — those write via Prisma directly and can't bust tags
 * themselves.
 */
export function revalidateAllGuides(): void {
	revalidateTag(GUIDE_PAGES_TAG, "max")
	revalidateGuides()
}

// #endregion
