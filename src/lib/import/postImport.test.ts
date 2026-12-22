import { describe, expect, it } from "vitest"
import { deriveDescription } from "@/lib/content/markdown"
import {
	calculateReadingTime,
	createSlug,
	SLUG_MAX_LENGTH,
} from "@/lib/utils/format"
import {
	buildPostFile,
	parseFrontmatter,
	setFrontmatterSlug,
} from "./frontmatter"
import {
	diffBodyLines,
	type ExistingPost,
	type ImportFile,
	parsePostFiles,
	planPostImport,
} from "./postImport"

const NOW = "2026-07-04-1200"

const LONG_BODY = Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ")

/**
 * A well-formed post file: frontmatter title, an explicit `slug:` line and a
 * body. Filename is decorative. The slug defaults to the title's slug only as
 * a fixture convenience; the importer itself never derives one.
 */
function fmFile(
	filename: string,
	title: string,
	body: string,
	slug = createSlug(title)
): ImportFile {
	return {
		filename,
		content: setFrontmatterSlug(buildPostFile(title, body), slug),
	}
}

/**
 * A post file whose title line is written verbatim. `buildPostFile` collapses
 * the title, so it can't carry the inner whitespace run a hand-edited file can.
 */
function rawTitleFile(
	filename: string,
	title: string,
	body: string
): ImportFile {
	return {
		filename,
		content: `---\ntitle: "${title}"\nslug: ${createSlug(title)}\n---\n\n${body}`,
	}
}

/** A post file that also carries an authored `description:` line. */
function fmFileWithDescription(
	filename: string,
	title: string,
	description: string,
	body: string
): ImportFile {
	return {
		filename,
		content: `---\ntitle: "${title}"\nslug: ${createSlug(title)}\ndescription: "${description}"\n---\n\n${body}`,
	}
}

function existing(overrides: Partial<ExistingPost> = {}): ExistingPost {
	const body = "Original body with a handful of words."

	return {
		id: 1,
		title: "Hello world",
		body,
		description: deriveDescription(body),
		datetime: "2026-01-01-0900",
		readingTime: calculateReadingTime(body),
		...overrides,
	}
}

function existingMap(post: ExistingPost, slug = "hello-world") {
	return new Map([[slug, post]])
}

// #region parsePostFiles

describe("parsePostFiles", () => {
	it("takes the title from frontmatter and the datetime from the filename", () => {
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-0937-any-label.md", "The tools", "Body text"),
		])

		expect(skipped).toEqual([])
		expect(parsed).toEqual([
			{
				filename: "2026-07-24-0937-any-label.md",
				title: "The tools",
				slug: "the-tools",
				datetime: "2026-07-24-0937",
				body: "Body text",
				description: null,
				slugRewrite: null,
			},
		])
	})

	it("skips a file without a `slug:` line instead of deriving one from the title", () => {
		// A title-derived slug could match an older post's, and the plan then
		// treated the new file as that post re-dated: `--overwrite` replaced it.
		const { parsed, skipped } = parsePostFiles([
			{
				filename: "2026-07-24-0937-weekly-links.md",
				content: buildPostFile("Weekly links", "Body"),
			},
		])

		expect(parsed).toEqual([])
		expect(skipped).toEqual([
			{
				filename: "2026-07-24-0937-weekly-links.md",
				reason: "Missing `slug:` frontmatter",
			},
		])
	})

	it("takes the slug from `slug:`, not from the filename label", () => {
		const { parsed } = parsePostFiles([
			fmFile(
				"2013-10-18-0313-debuggex-dot-com.md",
				"Debuggex.com",
				"Body",
				"debuggex"
			),
		])

		expect(parsed[0]?.title).toBe("Debuggex.com")
		expect(parsed[0]?.slug).toBe("debuggex")
	})

	it("uses an explicit `slug:` over the title and plans no rewrite", () => {
		const { parsed } = parsePostFiles([
			{
				filename: "2026-07-24-0937-renamed.md",
				content: `---\ntitle: "A much better title"\nslug: the-original-slug\n---\n\nBody.`,
			},
		])

		expect(parsed[0]?.slug).toBe("the-original-slug")
		expect(parsed[0]?.slugRewrite).toBeNull()
	})

	it("normalizes a non-canonical `slug:` and carries the fixed file content", () => {
		const { parsed } = parsePostFiles([
			{
				filename: "2026-07-24-0937-messy.md",
				content: `---\ntitle: "The tools"\nslug: "My Cool Slug"\n---\n\nBody.`,
			},
		])

		expect(parsed[0]?.slug).toBe("my-cool-slug")
		expect(parsed[0]?.slugRewrite).toEqual({
			content: `---\ntitle: "The tools"\nslug: my-cool-slug\n---\n\nBody.`,
			previous: "My Cool Slug",
		})
	})

	it("parses the rewrite content back to the resolved slug", () => {
		const { parsed } = parsePostFiles([
			fmFile(
				"2026-07-24-0937-the-tools.md",
				"The tools",
				"Body text",
				"The Tools"
			),
		])

		const rewritten = parseFrontmatter(parsed[0]?.slugRewrite?.content ?? "")
		expect(rewritten.slug).toBe("the-tools")
		expect(rewritten.title).toBe("The tools")
		expect(rewritten.body).toBe("Body text")
	})

	it("skips a `slug:` that normalizes to an empty slug", () => {
		const { parsed, skipped } = parsePostFiles([
			{
				filename: "2026-07-24-0937-punct.md",
				content: `---\ntitle: "The tools"\nslug: "!!!"\n---\n\nBody.`,
			},
		])

		expect(parsed).toEqual([])
		expect(skipped[0]?.reason).toMatch(/`slug:` normalizes to an empty slug/)
	})

	it("skips a `slug:` longer than the maximum instead of cutting it", () => {
		const { parsed, skipped } = parsePostFiles([
			fmFile(
				"2026-07-24-0937-long.md",
				"Long",
				"Body.",
				"a".repeat(SLUG_MAX_LENGTH + 1)
			),
		])

		expect(parsed).toEqual([])
		expect(skipped[0]?.reason).toBe(
			`\`slug:\` is longer than ${SLUG_MAX_LENGTH} characters`
		)
	})

	it("imports a `slug:` at exactly the maximum length", () => {
		const slug = "a".repeat(SLUG_MAX_LENGTH)
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-0937-long.md", "Long", "Body.", slug),
		])

		expect(skipped).toEqual([])
		expect(parsed[0]?.slug).toBe(slug)
	})

	it("measures the length after normalizing, not the raw `slug:` value", () => {
		// 101 raw characters that normalize to 100: the trailing hyphen goes.
		const raw = `${"a".repeat(SLUG_MAX_LENGTH)}-`
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-0937-long.md", "Long", "Body.", raw),
		])

		expect(skipped).toEqual([])
		expect(parsed[0]?.slug).toBe("a".repeat(SLUG_MAX_LENGTH))
	})

	it("detects a duplicate slug across files with different titles", () => {
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-a.md", "The tools", "Body one"),
			{
				filename: "2026-07-25-b.md",
				content: `---\ntitle: "Different title"\nslug: the-tools\n---\n\nBody two.`,
			},
		])

		expect(parsed).toHaveLength(1)
		expect(skipped[0]?.reason).toMatch(/Duplicate slug/)
	})

	it("defaults a missing time component to 0000", () => {
		const { parsed } = parsePostFiles([
			fmFile("2026-07-24-any-label.md", "The tools", "Body text"),
		])

		expect(parsed[0]?.datetime).toBe("2026-07-24-0000")
	})

	it("skips a malformed filename with the parser's reason", () => {
		const { parsed, skipped } = parsePostFiles([
			fmFile("notes.txt", "The tools", "Body"),
		])

		expect(parsed).toEqual([])
		expect(skipped[0]?.reason).toMatch(/yyyy-MM-dd/)
	})

	it("skips a file with no frontmatter title", () => {
		const { parsed, skipped } = parsePostFiles([
			{
				filename: "2026-07-24-0937-the-tools.md",
				content: "The tools\n\nBody text",
			},
		])

		expect(parsed).toEqual([])
		expect(skipped[0]?.reason).toMatch(/Missing `title:` frontmatter/)
	})

	it("imports a title with no letters or digits when the slug is explicit", () => {
		// Nothing is derived from the title, so a title like this is just a title.
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-punct.md", "!!!", "Body", "exclamations"),
		])

		expect(skipped).toEqual([])
		expect(parsed[0]?.slug).toBe("exclamations")
	})

	it("skips the second file with a duplicate slug", () => {
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-a.md", "Same title", "Body one"),
			fmFile("2026-07-25-b.md", "Same title", "Body two"),
		])

		expect(parsed).toHaveLength(1)
		expect(skipped[0]?.reason).toMatch(/Duplicate slug/)
	})

	it("gives a shared slug to the older file, whatever order they arrive in", () => {
		// By name, the 09:30 copy sorts ahead of the untimed (00:00) original.
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-0930-copy.md", "Same title", "Body two"),
			fmFile("2026-07-24-original.md", "Same title", "Body one"),
		])

		expect(parsed.map((file) => file.filename)).toEqual([
			"2026-07-24-original.md",
		])
		expect(skipped).toEqual([
			{
				filename: "2026-07-24-0930-copy.md",
				reason: expect.stringContaining("2026-07-24-original.md"),
			},
		])
	})

	it("skips every file sharing a slug at one datetime, each naming the other", () => {
		const { parsed, skipped } = parsePostFiles([
			fmFile("2026-07-24-a.md", "Same title", "Body one"),
			fmFile("2026-07-24-b.md", "Same title", "Body two"),
		])

		expect(parsed).toEqual([])
		expect(skipped).toEqual([
			{
				filename: "2026-07-24-a.md",
				reason: expect.stringContaining("2026-07-24-b.md"),
			},
			{
				filename: "2026-07-24-b.md",
				reason: expect.stringContaining("2026-07-24-a.md"),
			},
		])
	})

	it("skips a file whose body is empty", () => {
		const { skipped } = parsePostFiles([
			fmFile("2026-07-24-the-tools.md", "The tools", ""),
		])

		expect(skipped[0]?.reason).toMatch(/Body is empty/)
	})

	it("skips a blank `slug:` instead of deriving one from the title", () => {
		// Reported apart from a missing line, so the author learns the field
		// was seen and left empty.
		const { parsed, skipped } = parsePostFiles([
			{
				filename: "2026-07-24-0937-blank.md",
				content: `---\ntitle: "The tools"\nslug:\n---\n\nBody.`,
			},
		])

		expect(parsed).toEqual([])
		expect(skipped).toEqual([
			{ filename: "2026-07-24-0937-blank.md", reason: "`slug:` is blank" },
		])
	})

	// The parsed value trims to the resolved slug, so the old parsed-vs-resolved
	// comparison planned no rewrite and left the trailing space on disk.
	it("plans a rewrite when the on-disk slug differs only by trailing whitespace", () => {
		const { parsed } = parsePostFiles([
			{
				filename: "2026-07-24-0937-spaced.md",
				content: `---\ntitle: "The tools"\nslug: the-tools \n---\n\nBody.`,
			},
		])

		expect(parsed[0]?.slug).toBe("the-tools")
		expect(parsed[0]?.slugRewrite?.content).toBe(
			`---\ntitle: "The tools"\nslug: the-tools\n---\n\nBody.`
		)
	})

	it("preserves CRLF end-to-end when it rewrites the slug", () => {
		const { parsed } = parsePostFiles([
			{
				filename: "2026-07-24-0937-crlf.md",
				content: `---\r\ntitle: "The tools"\r\nslug: The Tools\r\n---\r\n\r\nBody.`,
			},
		])

		expect(parsed[0]?.slugRewrite?.content).toBe(
			`---\r\ntitle: "The tools"\r\nslug: the-tools\r\n---\r\n\r\nBody.`
		)
	})
})

// #endregion

// #region diffBodyLines

describe("diffBodyLines", () => {
	it("reports a changed line as one removed (DB) and one added (file)", () => {
		const db = "intro\ncontact me @rolandleth\noutro"
		const file = "intro\ncontact me @roland.leth.ro\noutro"

		expect(diffBodyLines(db, file)).toEqual({
			removed: ["contact me @rolandleth"],
			added: ["contact me @roland.leth.ro"],
		})
	})

	it("returns empty arrays for identical bodies", () => {
		expect(diffBodyLines("same\nlines", "same\nlines")).toEqual({
			removed: [],
			added: [],
		})
	})

	it("reports a purely added line", () => {
		expect(diffBodyLines("a\nb", "a\nb\nc")).toEqual({
			removed: [],
			added: ["c"],
		})
	})
})

// #endregion

// #region planPostImport — creates

describe("planPostImport — creates", () => {
	it("plans a create with derived description and reading time for a new slug", () => {
		const { parsed } = parsePostFiles([
			fmFile("2026-07-01-0900-fresh.md", "Fresh post", LONG_BODY),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.updates).toEqual([])
		expect(plan.skipped).toEqual([])
		expect(plan.creates).toHaveLength(1)

		const create = plan.creates[0]
		expect(create.slug).toBe("fresh-post")
		expect(create.section).toBe("tech")
		expect(create.description).toBe(deriveDescription(LONG_BODY))
		expect(create.readingTime).toBe(calculateReadingTime(LONG_BODY))
	})

	it("uses the file's description over a derived one", () => {
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-07-01-0900-fresh.md",
				"Fresh post",
				"Written for the search result.",
				LONG_BODY
			),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.creates[0]?.description).toBe("Written for the search result.")
	})

	it("stores the description as the schema measured it, inner whitespace collapsed", () => {
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-07-01-0900-fresh.md",
				"Fresh post",
				"Written  for   the search result.",
				LONG_BODY
			),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.creates[0]?.description).toBe("Written for the search result.")
	})

	it("stores the title as the schema measured it, inner whitespace collapsed", () => {
		// The parser trims only the ends. Storing its value let a tab or a doubled
		// space reach the row, although the schema measured the title without it.
		const { parsed } = parsePostFiles([
			rawTitleFile("2026-07-01-0900-fresh.md", "Fresh \t  post", LONG_BODY),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.creates[0]?.title).toBe("Fresh post")
	})

	it("derives the description when the file's line holds only spaces", () => {
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-07-01-0900-fresh.md",
				"Fresh post",
				"   ",
				LONG_BODY
			),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.creates[0]?.description).toBe(deriveDescription(LONG_BODY))
	})

	it("skips a create whose description is past the admin schema's cap", () => {
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-07-01-0900-long.md",
				"Long one",
				"x".repeat(161),
				"Body text"
			),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.creates).toEqual([])
		expect(plan.skipped[0]?.reason).toMatch(/description/)
	})

	it("imports future-dated files as published and past-dated as drafts", () => {
		const { parsed } = parsePostFiles([
			fmFile("2026-07-10-0900-scheduled.md", "Scheduled one", "Body text"),
			fmFile("2026-07-01-0900-past.md", "Past one", "Body text"),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		const scheduled = plan.creates.find((c) => c.slug === "scheduled-one")
		const past = plan.creates.find((c) => c.slug === "past-one")
		expect(scheduled?.published).toBe(true)
		expect(past?.published).toBe(false)
	})

	it("skips a create that fails the admin schema", () => {
		const { parsed } = parsePostFiles([
			fmFile("2026-07-01-0900-huge.md", "Huge post", "x".repeat(100_001)),
		])

		const plan = planPostImport(parsed, new Map(), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.creates).toEqual([])
		expect(plan.skipped[0]?.reason).toMatch(/body/)
	})
})

// #endregion

// #region planPostImport — overwrite

describe("planPostImport — overwrite", () => {
	it("skips an existing slug when overwrite is off", () => {
		const { parsed } = parsePostFiles([
			fmFile("2026-01-01-0900-hello.md", "Hello world", "New body"),
		])

		const plan = planPostImport(parsed, existingMap(existing()), {
			section: "tech",
			now: NOW,
			overwrite: false,
		})

		expect(plan.updates).toEqual([])
		expect(plan.skipped[0]?.reason).toMatch(/--overwrite/)
	})

	it("skips an unchanged file", () => {
		const row = existing()
		const { parsed } = parsePostFiles([
			fmFile("2026-01-01-0900-hello.md", "Hello world", row.body),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates).toEqual([])
		expect(plan.skipped[0]?.reason).toBe("Unchanged")
	})

	it("plans no title update when the file's title differs only by an inner whitespace run", () => {
		// Comparing the raw title planned an update here, and applying it wrote the
		// doubled spaces back over a title an admin save had collapsed.
		const row = existing()
		const { parsed } = parsePostFiles([
			rawTitleFile("2026-01-01-0900-hello.md", "Hello   world", row.body),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates).toEqual([])
		expect(plan.skipped[0]?.reason).toBe("Unchanged")
	})

	it("rewrites a stored title from before the collapse rule to its collapsed form", () => {
		const row = existing({ title: "Hello  world" })
		const { parsed } = parsePostFiles([
			fmFile("2026-01-01-0900-hello.md", "Hello world", row.body),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data).toEqual({ title: "Hello world" })
	})

	it("updates body, reading time, and a derived description on body change", () => {
		const row = existing()
		const { parsed } = parsePostFiles([
			fmFile("2026-01-01-0900-hello.md", "Hello world", LONG_BODY),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates).toHaveLength(1)
		const { data } = plan.updates[0]
		expect(data.body).toBe(LONG_BODY)
		expect(data.readingTime).toBe(calculateReadingTime(LONG_BODY))
		expect(data.description).toBe(deriveDescription(LONG_BODY))
	})

	it("preserves a hand-authored description when the body changes", () => {
		const row = existing({ description: "Hand written description." })
		const { parsed } = parsePostFiles([
			fmFile("2026-01-01-0900-hello.md", "Hello world", LONG_BODY),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data.description).toBeUndefined()
	})

	// Bodies diverge only past the 160-char description window, so a still-derived
	// description resolves to the same text — the body updates, the description doesn't.
	it("omits the description from the update when a derived description is unchanged", () => {
		const shared = Array.from({ length: 40 }, () => "word").join(" ")
		const row = existing({ body: `${shared} alpha` })
		const { parsed } = parsePostFiles([
			fmFile("2026-01-01-0900-hello.md", "Hello world", `${shared} beta`),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data.body).toBe(`${shared} beta`)
		expect(plan.updates[0]?.data.description).toBeUndefined()
	})

	it("writes a file description that differs from the stored one, body unchanged", () => {
		const row = existing()
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-01-01-0900-hello.md",
				"Hello world",
				"Written for the search result.",
				row.body
			),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data).toEqual({
			description: "Written for the search result.",
		})
	})

	it("lets a file description override one authored in the admin", () => {
		const row = existing({ description: "Authored in the admin." })
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-01-01-0900-hello.md",
				"Hello world",
				"Written for the search result.",
				row.body
			),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data.description).toBe(
			"Written for the search result."
		)
	})

	it("lets a derived description follow the new body even when the file carries it unchanged", () => {
		// A `.md` export writes the stored description into the file. Re-importing
		// that file after a body edit shouldn't pin the old excerpt: a description
		// equal to the old body's derivation was never written by hand.
		const row = existing()
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-01-01-0900-hello.md",
				"Hello world",
				row.description,
				LONG_BODY
			),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data.description).toBe(deriveDescription(LONG_BODY))
	})

	it("keeps an authored description when the file carries it unchanged and the body changes", () => {
		const row = existing({ description: "Written for the search result." })
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-01-01-0900-hello.md",
				"Hello world",
				"Written for the search result.",
				LONG_BODY
			),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data.body).toBe(LONG_BODY)
		expect(plan.updates[0]?.data.description).toBeUndefined()
	})

	it("treats a description line of only spaces as absent, so an authored one stays", () => {
		const row = existing({ description: "Authored in the admin." })
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-01-01-0900-hello.md",
				"Hello world",
				"   ",
				row.body
			),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates).toEqual([])
		expect(plan.skipped[0]?.reason).toBe("Unchanged")
	})

	it("skips a file whose description and body both match the stored row", () => {
		const row = existing({ description: "Written for the search result." })
		const { parsed } = parsePostFiles([
			fmFileWithDescription(
				"2026-01-01-0900-hello.md",
				"Hello world",
				"Written for the search result.",
				row.body
			),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates).toEqual([])
		expect(plan.skipped[0]?.reason).toBe("Unchanged")
	})

	it("never includes published in an update payload", () => {
		const row = existing()
		const { parsed } = parsePostFiles([
			fmFile("2026-01-01-0900-hello.md", "Hello world", LONG_BODY),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(Object.keys(plan.updates[0]?.data ?? {})).not.toContain("published")
	})

	it("updates only the title when only the title changed", () => {
		const row = existing()
		const { parsed } = parsePostFiles([
			// Title "Hello, world" (comma) → slug "hello-world" matches the row;
			// only the title text differs.
			fmFile("2026-01-01-0900-hello.md", "Hello, world", row.body),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data).toEqual({ title: "Hello, world" })
	})

	it("updates only the datetime when only the datetime changed", () => {
		const row = existing()
		const { parsed } = parsePostFiles([
			fmFile("2026-02-02-1000-hello.md", "Hello world", row.body),
		])

		const plan = planPostImport(parsed, existingMap(row), {
			section: "tech",
			now: NOW,
			overwrite: true,
		})

		expect(plan.updates[0]?.data).toEqual({ datetime: "2026-02-02-1000" })
	})
})

// #endregion
