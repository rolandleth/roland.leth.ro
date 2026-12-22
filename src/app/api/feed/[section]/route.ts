import { unstable_cache } from "next/cache"
import { plainTextNotFound } from "@/lib/api/apiErrors"
import { getSiteUrl } from "@/lib/auth/env"
import {
	FEED_AUTHOR_NAME,
	feedPathForSection,
	feedTitleForSection,
} from "@/lib/content/feed"
import { markdownToHtml } from "@/lib/content/markdown"
import { prisma } from "@/lib/db/db"
import { bySection, feedTag } from "@/lib/db/posts"
import { isValidSection, SECTIONS, type Section } from "@/lib/db/sections"
import { currentDatetimeString, postDatetimeToISO } from "@/lib/utils/format"
import { postPath } from "@/lib/utils/pagination"

// Prerender the per-section feeds and serve them from the route cache. The
// `feed-{section}` tag on the data cache below rides up onto the route-cache
// entry, so the same `revalidatePostSection` bust that refreshes the blog
// pages regenerates the feed XML — unlike the previous dynamic + CDN-header
// setup, where a tag bust couldn't purge the edge copy and an edit could stay
// stale for up to an hour. Route handlers are dynamic by default, hence the
// explicit opt-in.
export const dynamic = "force-static"
// Nothing busts `feed-{section}` when a post's `datetime` passes, so the
// `datetime <= now` filter in the handler needs an external trigger to re-run.
// That used to be `revalidate = 3600`, which regenerated the feed every hour
// whether or not a post had come due — and feed readers poll continuously, so
// it always did. `/api/cron/revalidate-scheduled` now checks first and busts
// `feed-{section}` only when something actually became live.

export function generateStaticParams() {
	return SECTIONS.map((section) => ({ section }))
}

// The sections are a constant, so any other value is a 404 that needs no
// function run and stores no entry of its own, as on the blog list.
export const dynamicParams = false

// The most recent N posts are included in the feed. 20 matches common reader
// defaults (e.g. Feedbin, NetNewsWire) — large enough for weekly readers to
// catch up, small enough to keep the cached payload bounded.
const FEED_ENTRY_LIMIT = 20

// Ceiling on the scheduled-post padding described on `makeFeedPostsCache`. Every
// padded row is a markdown render on each regeneration, and `futureCount` has no
// natural bound — a bulk import of backdated content is exactly why the cron
// carries its own `DUE_ROW_CAP`. 200 is the same number for the same reason: far
// past any real publishing schedule, near enough to keep the work bounded.
const FEED_FUTURE_PADDING_CAP = 200

// Per-section feed subtitle. Explicit rather than derived from the section name
// so each reads as a real sentence in a subscriber's reader, preserving the
// wording the pre-Next feed shipped for years.
const FEED_SUBTITLES: Record<Section, string> = {
	tech: "Software development thoughts by Roland Leth",
	life: "Personal development thoughts by Roland Leth",
}

/** Escapes characters that are special in XML to prevent feed breakage. */
function escapeXml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;")
}

/**
 * Neutralizes the CDATA section terminator inside a payload that will be wrapped
 * in `<![CDATA[ ... ]]>`. Any literal `]]>` in the HTML would otherwise close the
 * section early and break the XML; the canonical workaround is to split the
 * sequence across two CDATA sections.
 */
function escapeCdata(html: string): string {
	return html.replace(/\]\]>/g, "]]]]><![CDATA[>")
}

// Everything XML 1.0 doesn't allow in a document: most control characters, lone
// surrogates and two noncharacters. Escaping doesn't help; they have to go.
const INVALID_XML_CHARACTERS =
	/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu

/**
 * Removes the characters XML can't hold. One of them, pasted into one post,
 * makes the whole feed unreadable to a strict parser.
 */
function stripInvalidXml(xml: string): string {
	return xml.replace(INVALID_XML_CHARACTERS, "")
}

/**
 * Creates a cached fetcher for feed posts scoped to a single section.
 * Each section gets its own cache entry and tag so revalidation is precise:
 * invalidating `feed-tech` only busts the tech feed, not life, and vice versa.
 *
 * The cached payload is padded by the current scheduled-post count: we take
 * `FEED_ENTRY_LIMIT + futureCount` rows so that the handler can filter
 * `datetime <= now` and still emit a full feed. Scheduled posts therefore live
 * inside the cache and surface at the first regeneration after their `datetime`
 * passes — which the scheduled `revalidate-scheduled` run's `feed-{section}`
 * bust is what triggers. There is no route-level `revalidate` backstop any more; the
 * tests pin its absence.
 *
 * simplified: markdown is rendered for the future rows too, trading compute for
 * a simpler cache shape. The padding is capped because `futureCount` is not
 * otherwise bounded — a bulk import of future-dated posts (`/admin/posts/bulk`
 * exists) would otherwise render hundreds of bodies on every regeneration to
 * emit 20 entries. At the cap the feed is still correct, just no longer padded
 * enough to guarantee a full page of entries, which is the right trade at a
 * backlog size no real schedule reaches. Upgrade path: filter in SQL instead,
 * which needs `datetime` compared as a string against `currentDatetimeString()`.
 */
function makeFeedPostsCache(section: Section) {
	return unstable_cache(
		async () => {
			const futureCount = await prisma.post.count({
				where: {
					section,
					published: true,
					datetime: { gt: currentDatetimeString() },
				},
			})

			const posts = await prisma.post.findMany({
				where: { section, published: true },
				select: {
					title: true,
					slug: true,
					section: true,
					datetime: true,
					updatedAt: true,
					body: true,
					description: true,
				},
				orderBy: { datetime: "desc" },
				take: FEED_ENTRY_LIMIT + Math.min(futureCount, FEED_FUTURE_PADDING_CAP),
			})

			// Pre-render markdown here so the handler is pure template work. The
			// rendered HTML is included in the cached payload; `body` is dropped
			// since only the derived fields are needed. `updatedAt` is normalized
			// to ISO — `unstable_cache` JSON-serializes its return value, turning
			// `Date` into a string on cache hits.
			//
			// Root-relative URLs in the body come out absolute on the canonical
			// origin, since a feed reader resolves them against its own. The
			// origin is baked into the cached HTML: a change of domain shows in
			// the feed once a post mutation busts the tag.
			const baseUrl = getSiteUrl()

			return Promise.all(
				posts.map(async (post) => ({
					title: post.title,
					slug: post.slug,
					section: post.section,
					datetime: post.datetime,
					updatedAt: post.updatedAt.toISOString(),
					// Keyed `summary` because that's the Atom element it fills below.
					summary: post.description,
					htmlBody: await markdownToHtml(post.body, { baseUrl }),
				}))
			)
		},
		[`feed-posts-${section}`],
		{ tags: [feedTag(section)] }
	)
}

const feedPostsCache = bySection(makeFeedPostsCache)

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ section: string }> }
): Promise<Response> {
	const { section } = await params

	if (!isValidSection(section)) {
		return plainTextNotFound()
	}

	const cached = await feedPostsCache[section]()
	const now = currentDatetimeString()
	const posts = cached
		.filter((post) => post.datetime <= now)
		.slice(0, FEED_ENTRY_LIMIT)

	// Atom `<id>` elements must be stable across callers; `request.url` varies
	// with preview/proxy hosts, so feed readers would see different IDs for the
	// same entry. `getSiteUrl()` resolves to the canonical origin from env
	// (`NEXT_PUBLIC_SITE_URL`), matching `sitemap.ts` and `layout.tsx`.
	const SITE_URL = getSiteUrl()

	const feedTitle = feedTitleForSection(section)
	// `<id>` is a permanent identifier readers use to de-duplicate a feed, so it
	// stays pinned to the original `/api/feed/:section` URL — changing it would
	// orphan every existing subscription. `rel="self"` is the *current* retrieval
	// location, so it points at the canonical pretty URL that autodiscovery and
	// the rewrite in `legacyRoutes.ts` expose; readers converge onto it over time.
	const feedId = `${SITE_URL}/api/feed/${section}`
	const feedSelfUrl = `${SITE_URL}${feedPathForSection(section)}`
	const blogUrl = `${SITE_URL}/blog/${section}`
	const rights = `Copyright (c) 2013–${new Date().getFullYear()}, ${FEED_AUTHOR_NAME}`

	// Derive each entry's timestamps once so the entry XML and the feed-level
	// `<updated>` below draw from the same values.
	const entries = posts.map((post) => {
		const postUrl = `${SITE_URL}${postPath(post)}`
		// Fall back to `updatedAt` if the stored `datetime` is malformed; an
		// Atom `<published>null</published>` would invalidate the whole feed
		// for strict readers.
		const published =
			postDatetimeToISO(post.datetime) ?? new Date(post.updatedAt).toISOString()
		// Entry `<updated>` is the LATER of publish time and last DB edit. A
		// scheduled post is authored (its `updatedAt`) days before it publishes,
		// so keying `<updated>` off `updatedAt` alone would surface a just-live
		// post with a timestamp already in a reader's past — readers polling on
		// `<updated>` would never refetch, and never show it. Taking the max lets
		// publication itself count as the modification that advances the feed.
		const updated = new Date(
			Math.max(
				new Date(published).getTime(),
				new Date(post.updatedAt).getTime()
			)
		).toISOString()

		return { postUrl, post, published, updated }
	})

	// Feed `<updated>` tracks the most recent entry `<updated>`, so a newly
	// published scheduled post advances the whole feed, not just its own entry.
	// Falls back to now for an empty feed.
	const feedUpdated =
		entries.length > 0
			? new Date(
					Math.max(...entries.map((entry) => new Date(entry.updated).getTime()))
				).toISOString()
			: new Date().toISOString()

	const entriesXml = entries
		.map(
			({ postUrl, post, published, updated }) => `  <entry>
    <title>${escapeXml(post.title)}</title>
    <link href="${postUrl}" />
    <id>${postUrl}</id>
    <published>${published}</published>
    <updated>${updated}</updated>
    <summary>${escapeXml(post.summary)}</summary>
    <content type="html"><![CDATA[${escapeCdata(post.htmlBody)}]]></content>
  </entry>`
		)
		.join("\n")

	const feed = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeXml(feedTitle)}</title>
  <subtitle>${escapeXml(FEED_SUBTITLES[section])}</subtitle>
  <link href="${feedSelfUrl}" rel="self" type="application/atom+xml" />
  <link href="${blogUrl}" />
  <id>${feedId}</id>
  <updated>${feedUpdated}</updated>
  <author>
    <name>${escapeXml(FEED_AUTHOR_NAME)}</name>
    <uri>${SITE_URL}</uri>
  </author>
  <icon>${SITE_URL}/images/favicons/192x192.png</icon>
  <rights>${escapeXml(rights)}</rights>
${entriesXml}
</feed>`

	// No hand-set `Cache-Control`: the route is statically cached, so the
	// platform manages edge caching and the `feed-{section}` tag bust above
	// governs freshness. A hand-set header would survive the bust on the CDN copy
	// and serve a stale feed until it expired — the same fix the post `.md` and
	// llms.txt routes carry.
	return new Response(stripInvalidXml(feed), {
		status: 200,
		headers: {
			"Content-Type": "application/atom+xml; charset=utf-8",
		},
	})
}
