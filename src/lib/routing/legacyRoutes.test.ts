import {
	getRedirectUrl,
	unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"
import {
	LEGACY_REDIRECTS,
	LEGACY_REWRITES,
	SECTION_PATTERN,
} from "@/lib/routing/legacyRoutes"

// These rules are consumed by Next's routing layer, not by app code. Most tests
// here pin the rule SET: that no legacy URL shape silently disappears, and that
// every rule still points at a destination the app actually serves. The
// "followed to the end" block runs real URLs through Next's own matcher.

function findRedirect(source: string) {
	return LEGACY_REDIRECTS.find((rule) => rule.source === source)
}

// The two pagination rules pin `:section` to the known set rather than leaving
// it bare. Built from the module's own exported `SECTION_PATTERN`, not a
// second `SECTIONS.join("|")` — a locally rebuilt copy can't see a change in
// how the module actually constructs the pattern.
const SECTION_PARAM = `:section(${SECTION_PATTERN})`
const PAGE_QUERY_SOURCE = `/blog/${SECTION_PARAM}`
const PAGE_ONE_SOURCE = `/blog/${SECTION_PARAM}/p/1`
const BROKEN_FEED_SOURCE = `/api/feed/undefined/blog/${SECTION_PARAM}/:slug([a-z0-9-]+)`

// #region Redirects

describe("LEGACY_REDIRECTS", () => {
	it("redirects the old privacy policy URL", () => {
		expect(findRedirect("/privacy-policy")).toMatchObject({
			destination: "/privacy",
			permanent: true,
		})
	})

	it.each([
		["blog posts", "/blog/:section/:slug+"],
		["the archive", "/blog/:section/archive"],
		["search", "/blog/:section/search"],
		["the section root", "/blog/:section"],
		["the section feed", "/api/feed/:section"],
	])("keeps a section-parameterised rule for %s", (_label, destination) => {
		expect(
			LEGACY_REDIRECTS.some((rule) => rule.destination === destination)
		).toBe(true)
	})

	it("builds section rules from SECTIONS rather than hardcoding them", () => {
		// Adding a section must extend every legacy rule at once. Checked against
		// the module's own `SECTION_PATTERN` rather than each section name in
		// isolation — a per-name `toContain` loop passes just as happily against
		// an over-broad pattern like `(tech|life|.*)`, since every real section
		// name is still a substring of that too.
		const sectionRules = LEGACY_REDIRECTS.filter((rule) =>
			rule.source.includes(":section(")
		)

		expect(sectionRules.length).toBeGreaterThan(0)

		for (const rule of sectionRules) {
			expect(rule.source).toContain(`:section(${SECTION_PATTERN})`)
		}
	})

	it.each([
		"/feed",
		"/:alias(rss|rss\\.xml|feed\\.xml|atom\\.xml|index\\.xml)",
	])("points the sectionless feed URL %s at the default section", (source) => {
		// Pinned to `tech` deliberately: resolving this from `SECTIONS[0]` would
		// silently repoint every existing subscriber's feed if the array is ever
		// reordered.
		expect(findRedirect(source)?.destination).toBe("/api/feed/tech")
	})

	it("requires at least one slug segment on the blog rule", () => {
		// `:slug+`, not `:slug*` — with `*` the rule also matches `/tech/blog/`
		// and redirects it to a slugless `/blog/tech/`, which 404s.
		//
		// Matched on the exact destination, not a prefix: the broken-feed rule
		// below also lands on `/blog/:section/:slug`, so a `startsWith` selector
		// could pick either rule depending on array order.
		const rule = LEGACY_REDIRECTS.find(
			(entry) => entry.destination === "/blog/:section/:slug+"
		)

		expect(rule?.source).toContain(":slug+")
	})

	it("redirects legacy ?page=N to the path form", () => {
		// Page 1 stopped reading `searchParams` so the route could prerender;
		// without this, every indexed or bookmarked `?page=` URL renders page 1
		// silently instead of the page that was linked.
		const rule = findRedirect(PAGE_QUERY_SOURCE)

		expect(rule).toMatchObject({
			destination: "/blog/:section/p/:page",
			permanent: true,
		})
		expect(rule?.has).toEqual([
			{ type: "query", key: "page", value: "(?<page>[2-9]|[1-9]\\d+)" },
		])
	})

	it("captures the page number as a named group", () => {
		// The destination interpolates `:page`, which only resolves if `has`
		// exposes it as a named capture. A bare `.*` value would match but
		// leave `:page` undefined in the destination.
		const rule = findRedirect(PAGE_QUERY_SOURCE)

		expect(rule?.has?.[0]).toHaveProperty("value", "(?<page>[2-9]|[1-9]\\d+)")
		expect(rule?.destination).toContain(":page")
	})

	it.each([
		["2", true],
		["9", true],
		["10", true],
		["12", true],
		["21", true],
		// Page 1 must fall through. Next carries the query string along, so
		// matched, `?page=1` went to `/p/1?page=1`, the `/p/1` rule sent that back
		// to `/blog/:section?page=1`, and the two looped until the browser gave up.
		["1", false],
		["abc", false],
		["2abc", false],
		["1abc", false],
		// The reason the pattern isn't a plain `\d+`. The destination
		// route rejects any segment that isn't exactly its own parsed form, so
		// these matched, redirected, and 404'd — a rule whose entire job is
		// carrying SEO signal forward, delivering it to a dead end. Unmatched,
		// they fall through to `/blog/:section` and render page 1.
		["0", false],
		["02", false],
		["007", false],
	])("matches page value %s: %s", (value, expected) => {
		// Only the pattern is checked here — whether an unmatched value actually
		// reaches a live 200 belongs to Next's compiled router (this file's own
		// top comment), not a unit test. The other half of the claim, that the
		// fallthrough renders page 1 rather than erroring, comes from
		// `(list)/page.test.tsx`'s "does not read searchParams": that page
		// ignores the query string entirely, so ANY unmatched `?page=` value —
		// not just these three — renders the same page 1 a bare `/blog/:section`
		// would. This test and that one are the two halves of one claim.
		const rule = findRedirect(PAGE_QUERY_SOURCE)
		const pattern = new RegExp(`^${rule?.has?.[0]?.value}$`)

		expect(pattern.test(value)).toBe(expected)
	})

	it.each([PAGE_QUERY_SOURCE, PAGE_ONE_SOURCE])(
		"pins the section in %s rather than leaving it bare",
		(source) => {
			// Bare, `/blog/bogus?page=2` redirected to `/blog/bogus/p/2` and 404'd
			// there — a redirect into a dead end where a direct 404 was available.
			// Every other rule in the file pins the section; these two didn't.
			//
			// `findRedirect` searches for the FULLY PINNED source string above
			// (built from the real `SECTION_PATTERN`) — if the production rule
			// used a bare `:section` instead, no rule would match it and this
			// would fail. A further per-section loop over `source` here would
			// only be checking that `SECTIONS.join("|")` contains its own
			// elements, which is true by construction and asserts nothing about
			// the production code.
			expect(findRedirect(source)).toBeDefined()
		}
	)

	it("collapses /p/1 onto the bare section path", () => {
		// One page, one URL. `blogPagePath` keeps internal links off `/p/1`;
		// this catches anything hand-typed or previously indexed.
		expect(findRedirect(PAGE_ONE_SOURCE)).toMatchObject({
			destination: "/blog/:section",
			permanent: true,
		})
	})

	it("recovers the broken-feed URLs the undefined origin produced", () => {
		// The April 2026 feed emitted `undefined/blog/:section/:slug` as a
		// relative reference, which consumers resolved against `/api/feed/` —
		// crawlers still hit the result, and `robots.ts` re-allows `/api/feed/`.
		const rule = findRedirect(BROKEN_FEED_SOURCE)

		expect(rule).toMatchObject({
			destination: "/blog/:section/:slug",
			permanent: true,
		})
	})

	it("constrains the broken-feed slug to the shape createSlug produces", () => {
		// An unconstrained tail would redirect junk paths into a 404 instead of
		// letting them 404 directly — the dead-end the `[1-9]\d*` page pattern
		// above exists to avoid.
		expect(findRedirect(BROKEN_FEED_SOURCE)?.source).toContain(
			":slug([a-z0-9-]+)"
		)
	})

	it("marks every legacy redirect permanent", () => {
		// These carry the SEO signal of the pre-restructure URLs. A temporary
		// redirect would leave the old URL as the indexed one.
		for (const rule of LEGACY_REDIRECTS) {
			expect(rule).toMatchObject({ permanent: true })
		}
	})
})

// #endregion

// #region Followed redirects

/** Enough for any real chain; a loop runs past it. */
const MAX_HOPS = 5

/**
 * Follows `path` through the redirects with Next's own matcher, and returns the
 * path and query it settles on. Throws on a loop.
 */
async function followRedirects(path: string): Promise<string> {
	let url = new URL(path, "https://example.com")

	for (let hop = 0; hop < MAX_HOPS; hop += 1) {
		const response = await unstable_getResponseFromNextConfig({
			url: url.toString(),
			nextConfig: { redirects: () => Promise.resolve(LEGACY_REDIRECTS) },
		})
		const location = getRedirectUrl(response)

		if (location === null) {
			return url.pathname + url.search
		}

		url = new URL(location)
	}

	throw new Error(`${path} still redirects after ${MAX_HOPS} hops`)
}

describe("LEGACY_REDIRECTS — followed to the end", () => {
	it.each([
		["/privacy-policy", "/privacy"],
		["/tech/blog/my-post", "/blog/tech/my-post"],
		["/life/blog/my-post", "/blog/life/my-post"],
		["/tech/archive", "/blog/tech/archive"],
		["/tech/search?q=swift", "/blog/tech/search?q=swift"],
		["/life", "/blog/life"],
		["/life/feed", "/api/feed/life"],
		["/feed", "/api/feed/tech"],
		["/atom.xml", "/api/feed/tech"],
		["/blog/tech/p/1", "/blog/tech"],
		["/api/feed/undefined/blog/tech/my-post", "/blog/tech/my-post"],
	])("%s ends at %s", async (path, expected) => {
		expect(await followRedirects(path)).toBe(expected)
	})

	// `?page=2` can't be followed here: Next's test helper drops what `has`
	// captures, so `:page` has no value. The capture tests above cover it.
	it.each([
		"/blog/tech?page=1",
		"/blog/tech/p/1?page=1",
		"/blog/tech?page=0",
		"/blog/tech?page=02",
	])("%s settles on page 1 instead of looping", async (path) => {
		const end = await followRedirects(path)

		expect(end.split("?")[0]).toBe("/blog/tech")
	})

	it.each(["/blog/bogus?page=2", "/bogus/archive", "/rss-reader", "/my-post"])(
		"%s isn't redirected",
		async (path) => {
			expect(await followRedirects(path)).toBe(path)
		}
	)
})

// #endregion

// #region Rewrites

describe("LEGACY_REWRITES", () => {
	it("rewrites the pretty feed URL to the feed handler", () => {
		const rule = LEGACY_REWRITES.find((entry) =>
			entry.source.endsWith("/feed.xml")
		)

		expect(rule?.destination).toBe("/api/feed/:section")
	})

	it("rewrites the post markdown export to its route handler", () => {
		const rule = LEGACY_REWRITES.find(
			(entry) =>
				entry.source.startsWith("/blog/") && entry.source.endsWith(".md")
		)

		expect(rule?.destination).toBe("/api/blog/:section/:slug/md")
	})

	it("rewrites the guide markdown export to its route handler", () => {
		const rule = LEGACY_REWRITES.find((entry) =>
			entry.source.startsWith("/guides/")
		)

		expect(rule?.source).toBe("/guides/:slug([a-z0-9-]+).md")
		expect(rule?.destination).toBe("/api/guides/:slug/md")
	})

	it("constrains every markdown slug to the shape createSlug produces", () => {
		// The `.md` suffix is only unambiguous because a slug can't contain a dot.
		// A looser pattern would make `/blog/tech/some.name.md` split arbitrarily.
		const rules = LEGACY_REWRITES.filter((entry) =>
			entry.source.endsWith(".md")
		)

		expect(rules).toHaveLength(2)

		for (const rule of rules) {
			expect(rule.source).toContain(":slug([a-z0-9-]+)")
		}
	})

	it("scopes every blog rewrite to a known section", () => {
		const blogRules = LEGACY_REWRITES.filter((entry) =>
			entry.source.startsWith("/blog/")
		)

		expect(blogRules.length).toBeGreaterThan(0)

		for (const rule of blogRules) {
			expect(rule.source).toContain(`:section(${SECTION_PATTERN})`)
		}
	})
})

// #endregion
