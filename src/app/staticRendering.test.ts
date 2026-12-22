import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"
import { stripComments } from "@/test/sourceText"

// Every public page is built ahead of time. Next decides that at build time from
// whether the code mentions a per-request API, so one careless reference moves a
// page to a function run on every visit, and nothing about the page looks
// different. This walks the whole app, so a new page is covered too.

const APP_DIR = join(process.cwd(), "src", "app")

/**
 * Rendered per request on purpose: the preview has to stop once its post goes
 * live, and search answers the query in the URL.
 */
const DYNAMIC_PAGES = [
	"blog/[section]/[slug]/override-preview/page.tsx",
	"blog/[section]/search/page.tsx",
]

const PER_REQUEST_API =
	/\bsearchParams\b|\bcookies\(|\bheaders\(|\bconnection\(|\bdraftMode\(|\bunstable_noStore\b|force-dynamic/

/** The public pages and layouts, as app-relative paths. The admin is per request. */
function publicPages(dir: string = APP_DIR): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name)

		if (entry.isDirectory()) {
			const isPrivate = dir === APP_DIR && ["admin", "api"].includes(entry.name)

			return isPrivate ? [] : publicPages(path)
		}

		return ["page.tsx", "layout.tsx"].includes(entry.name)
			? [relative(APP_DIR, path)]
			: []
	})
}

function usesPerRequestApi(page: string): boolean {
	return PER_REQUEST_API.test(
		stripComments(readFileSync(join(APP_DIR, page), "utf8"))
	)
}

describe("static rendering", () => {
	it("only the preview and search pages render per request", () => {
		expect(publicPages().filter(usesPerRequestApi).sort()).toEqual(
			DYNAMIC_PAGES
		)
	})

	it("sees the pages it guards", () => {
		// The check above would pass on an empty list.
		expect(publicPages()).toEqual(
			expect.arrayContaining([
				"layout.tsx",
				"page.tsx",
				"guides/[slug]/page.tsx",
				"projects/[slug]/page.tsx",
				"blog/[section]/[slug]/page.tsx",
			])
		)
	})
})
