import { describe, expect, it } from "vitest"
import {
	ProjectPageLayout,
	ProjectProminence,
	ProjectStatus,
} from "@/generated/prisma/enums"
import { PRODUCT_PAGE_TEXT_KEYS } from "@/lib/api/schemas"
import {
	ADMIN_EDITED_PROJECT_COLUMNS,
	blobKeyFor,
	blobPrefixFor,
	changedColumns,
	contentHashFor,
	describeDraftSkip,
	draftManifestSlug,
	forEachSectionImage,
	hasSameContent,
	isLocalImageRef,
	parseResolvedManifest,
	listManifestImagePaths,
	isDraftManifest,
	parseManifest,
	placeholderBlobUrl,
	projectImageUrls,
	type ProjectManifest,
	requiredProjectFields,
	requireManifestSlug,
	resolveManifestImageRefs,
	selectProjectFolders,
	syntheticBlobUrl,
} from "./projectImport"

// #region isLocalImageRef

describe("isLocalImageRef", () => {
	it("treats relative paths as local refs", () => {
		expect(isLocalImageRef("./icon.png")).toBe(true)
		expect(isLocalImageRef("shots/1.png")).toBe(true)
	})

	it("treats absolute http(s) URLs as already-hosted (not local)", () => {
		expect(isLocalImageRef("https://example.com/a.png")).toBe(false)
		expect(isLocalImageRef("http://example.com/a.png")).toBe(false)
		// Case-insensitive so a stray uppercase scheme isn't mistaken for a path.
		expect(isLocalImageRef("HTTPS://example.com/a.png")).toBe(false)
	})

	it("rejects null, undefined, non-strings, and blank strings", () => {
		expect(isLocalImageRef(null)).toBe(false)
		expect(isLocalImageRef(undefined)).toBe(false)
		expect(isLocalImageRef(123)).toBe(false)
		expect(isLocalImageRef("")).toBe(false)
		expect(isLocalImageRef("   ")).toBe(false)
	})
})

// #endregion

// #region requireManifestSlug

describe("requireManifestSlug", () => {
	it("returns the manifest's slug, not one derived from the name", () => {
		expect(
			requireManifestSlug({ name: "Reckon — Time Tracker", slug: "reckon" })
		).toBe("reckon")
	})

	it.each([
		["missing", undefined],
		["null", null],
		["empty", ""],
	])("throws when the slug is %s, instead of deriving one", (_label, slug) => {
		// A name-derived slug moved with every manifest rename and created a
		// second project beside the old one.
		expect(() => requireManifestSlug({ name: "Reckon", slug })).toThrow(
			/has no slug/
		)
	})

	it.each([
		["a number", 42],
		["a boolean", true],
		["an array", ["reckon"]],
	])("throws when the slug is %s, as untyped JSON can hold", (_label, slug) => {
		// The manifest is parsed JSON, so the declared type doesn't hold at runtime.
		const manifest = { name: "Reckon", slug } as unknown as Parameters<
			typeof requireManifestSlug
		>[0]

		expect(() => requireManifestSlug(manifest)).toThrow(/has no slug/)
	})

	it.each(["Bad Slug", "  continuum  ", "my--app", "-app"])(
		"throws on the non-canonical slug %j instead of rewriting it",
		(slug) => {
			expect(() => requireManifestSlug({ name: "Whatever", slug })).toThrow(
				/invalid slug/
			)
		}
	)
})

// #endregion

// #region selectProjectFolders

describe("selectProjectFolders", () => {
	const FOLDERS = ["reckon", "continuum", "atlas"]

	it("selects every folder, sorted, when there are no filters", () => {
		expect(selectProjectFolders(FOLDERS, [])).toEqual({
			selected: ["atlas", "continuum", "reckon"],
		})
	})

	it("selects only the named folders, sorted", () => {
		expect(selectProjectFolders(FOLDERS, ["reckon", "atlas"])).toEqual({
			selected: ["atlas", "reckon"],
		})
	})

	it("refuses the whole run when one filter of several matches nothing", () => {
		// Importing `reckon` and skipping the typo would exit 0 on a partial run.
		expect(selectProjectFolders(FOLDERS, ["reckon", "contnuum"])).toEqual({
			missing: ["contnuum"],
		})
	})

	it("names every unmatched filter, in the order given", () => {
		expect(selectProjectFolders(FOLDERS, ["zeta", "reckon", "beta"])).toEqual({
			missing: ["zeta", "beta"],
		})
	})

	it("matches case-sensitively, as folder names on disk do", () => {
		expect(selectProjectFolders(FOLDERS, ["Reckon"])).toEqual({
			missing: ["Reckon"],
		})
	})

	it("does not match a filter against part of a folder name", () => {
		expect(selectProjectFolders(FOLDERS, ["reck"])).toEqual({
			missing: ["reck"],
		})
	})

	it("selects a folder once when its filter is repeated", () => {
		expect(selectProjectFolders(FOLDERS, ["reckon", "reckon"])).toEqual({
			selected: ["reckon"],
		})
	})

	it("lists a repeated unmatched filter once", () => {
		expect(
			selectProjectFolders(FOLDERS, ["zeta", "reckon", "zeta", "beta"])
		).toEqual({ missing: ["zeta", "beta"] })
	})

	it("reports a filter as missing when there are no folders at all", () => {
		expect(selectProjectFolders([], ["reckon"])).toEqual({
			missing: ["reckon"],
		})
	})

	it("selects nothing when there are no folders and no filters", () => {
		// The script turns this into "Nothing to import." and a non-zero exit.
		expect(selectProjectFolders([], [])).toEqual({ selected: [] })
	})

	it("does not reorder the caller's folder list", () => {
		const folders = [...FOLDERS]

		selectProjectFolders(folders, [])

		expect(folders).toEqual(FOLDERS)
	})
})

// #endregion

// #region required fields, through parseManifest

// The check is private to the module: `parseManifest` is the only way to read a
// manifest, which is what stops the script from skipping it.
describe("parseManifest — required fields", () => {
	const allFields = {
		name: "Reckon",
		prominence: "high",
		pageLayout: "product",
		status: "live",
		isOwnApp: true,
	} satisfies ProjectManifest

	it("accepts a manifest that sets every field, false included", () => {
		expect(() => parseManifest(JSON.stringify(allFields))).not.toThrow()
		expect(() =>
			parseManifest(
				JSON.stringify({
					name: "Old client app",
					prominence: "low",
					pageLayout: "portfolio",
					status: "discontinued",
					isOwnApp: false,
				})
			)
		).not.toThrow()
	})

	it.each(["high", "medium", "low"])("accepts prominence %s", (prominence) => {
		const raw = JSON.stringify({ ...allFields, prominence })

		expect(parseManifest(raw).prominence).toBe(prominence)
	})

	it.each(["comingSoon", "live", "discontinued"])(
		"accepts status %s",
		(status) => {
			const raw = JSON.stringify({ ...allFields, status })

			expect(parseManifest(raw).status).toBe(status)
		}
	)

	// The import replaces the row, so a left-out field would silently reset the
	// value set in the admin.
	it("names the field a manifest leaves out, with its values", () => {
		const { isOwnApp: _omitted, ...withoutOwnApp } = allFields

		expect(() => parseManifest(JSON.stringify(withoutOwnApp))).toThrow(
			/must set isOwnApp \(true or false\)/
		)
	})

	it("names every missing field at once, in order", () => {
		expect(() => parseManifest(JSON.stringify({ name: "Reckon" }))).toThrow(
			"Manifest must set prominence (high or medium or low), pageLayout (product or portfolio), status (comingSoon or live or discontinued), isOwnApp (true or false)."
		)
	})

	// The manifest is untrusted JSON, so any value can arrive in any field.
	it.each([
		["prominence", "featured"],
		["prominence", "High"],
		["pageLayout", "magazine"],
		["pageLayout", true],
		["status", "coming soon"],
		["status", "Live"],
		["status", false],
		["isOwnApp", null],
	])("rejects %s set to %j", (key, value) => {
		const raw = JSON.stringify({ ...allFields, [key]: value })

		expect(() => parseManifest(raw)).toThrow(new RegExp(`must set ${key} \\(`))
	})

	// A manifest written for the old model: the import would ignore its
	// `isFeatured` and lose the author's choice without a word, so it's refused
	// with the replacement named.
	it.each([true, false])(
		"refuses a manifest that still sets isFeatured (%s), naming the replacement",
		(isFeatured) => {
			const raw = JSON.stringify({ ...allFields, isFeatured })

			expect(() => parseManifest(raw)).toThrow(
				/still sets "isFeatured", which became "prominence".*"pageLayout"/
			)
		}
	)

	it("refuses isFeatured even when the rest is missing, so the old key is named first", () => {
		const raw = JSON.stringify({ name: "Reckon", isFeatured: true })

		expect(() => parseManifest(raw)).toThrow(/still sets "isFeatured"/)
	})

	// `isDiscontinued` became `status`: importing it would drop the author's
	// choice, and a manifest setting both would leave the reader to guess.
	it.each([
		[true, '"discontinued"'],
		[false, '"live"'],
	])(
		"refuses a manifest that still sets isDiscontinued (%s), naming the replacement",
		(isDiscontinued, replacement) => {
			const raw = JSON.stringify({ ...allFields, isDiscontinued })

			let message = ""

			try {
				parseManifest(raw)
			} catch (error) {
				message = error instanceof Error ? error.message : String(error)
			}

			expect(message).toMatch(
				/still sets "isDiscontinued", which became "status" \(comingSoon, live, discontinued\)/
			)
			expect(message).toContain(replacement)
		}
	)

	it("refuses isDiscontinued even when the rest is missing, so the old key is named first", () => {
		const raw = JSON.stringify({ name: "Reckon", isDiscontinued: false })

		expect(() => parseManifest(raw)).toThrow(/still sets "isDiscontinued"/)
	})

	// An offer's `isBestValue` became `isHighlighted`: the schema would strip
	// the old key and the price would lose its highlight without a word.
	it.each([true, false])(
		"refuses a manifest whose offer still sets isBestValue (%s), naming the replacement",
		(isBestValue) => {
			const raw = JSON.stringify({
				...allFields,
				offers: [
					{ name: "Pro, monthly", price: "2.99", priceCurrency: "USD" },
					{
						name: "Pro, yearly",
						price: "19.99",
						priceCurrency: "USD",
						isBestValue,
					},
				],
			})

			expect(() => parseManifest(raw)).toThrow(
				/still sets "isBestValue" on an offer, which became "isHighlighted"/
			)
		}
	)

	it("refuses isBestValue even when the rest is missing, so the old key is named first", () => {
		const raw = JSON.stringify({
			name: "Reckon",
			offers: [{ name: "Pro", isBestValue: true }],
		})

		expect(() => parseManifest(raw)).toThrow(/still sets "isBestValue"/)
	})

	it("accepts offers that set isHighlighted, and offers that aren't objects reach the schema untouched", () => {
		const highlighted = JSON.stringify({
			...allFields,
			offers: [{ name: "Pro, yearly", isHighlighted: true }],
		})
		const malformed = JSON.stringify({ ...allFields, offers: [null, "Pro"] })

		expect(() => parseManifest(highlighted)).not.toThrow()
		expect(() => parseManifest(malformed)).not.toThrow()
	})
})

// #endregion

// #region parseManifest

describe("parseManifest", () => {
	// The import script reads every manifest through this, so these pin that the
	// field check can't be skipped on the way in, dry run included.
	it("returns a manifest that sets every field", () => {
		const raw = JSON.stringify({
			name: "Reckon",
			prominence: "high",
			pageLayout: "product",
			status: "live",
			isOwnApp: true,
		})

		expect(parseManifest(raw)).toEqual({
			name: "Reckon",
			prominence: "high",
			pageLayout: "product",
			status: "live",
			isOwnApp: true,
		})
	})

	it("rejects a manifest that leaves a field out, naming it", () => {
		const raw = JSON.stringify({
			name: "Reckon",
			prominence: "high",
			pageLayout: "product",
			status: "live",
		})

		expect(() => parseManifest(raw)).toThrow(/must set isOwnApp/)
	})

	it("reports malformed JSON", () => {
		expect(() => parseManifest('{ "name": ')).toThrow(/^Invalid JSON: /)
	})

	it.each([
		["null", "null"],
		["an array", "[]"],
		["a string", '"Reckon"'],
	])("rejects %s, which parses but isn't a manifest", (_label, raw) => {
		expect(() => parseManifest(raw)).toThrow(
			"The manifest must be a JSON object."
		)
	})

	it("refuses a draft, so a missing draft check can't import it", () => {
		const raw = JSON.stringify({
			name: "Digest",
			isDraft: true,
			prominence: "high",
			pageLayout: "product",
			status: "live",
			isOwnApp: true,
		})

		expect(() => parseManifest(raw)).toThrow(/draft/)
	})

	it("accepts `isDraft: false` as a manifest that's ready", () => {
		const raw = JSON.stringify({
			name: "Digest",
			isDraft: false,
			prominence: "high",
			pageLayout: "product",
			status: "live",
			isOwnApp: true,
		})

		expect(parseManifest(raw).name).toBe("Digest")
	})

	it("refuses placeholders anywhere in the text, naming each field", () => {
		// A `[VERIFY: …]` note in a section body once reached the live page.
		const raw = JSON.stringify({
			name: "Reckon",
			prominence: "high",
			pageLayout: "product",
			status: "live",
			isOwnApp: true,
			sections: [
				{
					kind: "text",
					layout: "split",
					title: "Why it exists",
					description:
						"Shipping for 15 years [VERIFY: the 15 years], making calls.",
				},
				{
					kind: "steps",
					title: "How it works",
					items: [{ title: "Log", description: "[ASIDE: a detail]" }],
				},
			],
			links: [{ label: "Support", url: "TODO: support URL" }],
		})

		let message = ""

		try {
			parseManifest(raw)
		} catch (error) {
			message = error instanceof Error ? error.message : String(error)
		}

		expect(message).toMatch(/still holds placeholders/)
		expect(message).toContain(
			"sections[0].description: [VERIFY: the 15 years], making calls."
		)
		expect(message).toContain("sections[1].items[0].description: [ASIDE")
		expect(message).toContain("links[0].url: TODO: support URL")
	})

	it("doesn't take ordinary text for a placeholder", () => {
		// A to-do app, brackets and the word "verify" in a sentence are copy.
		const raw = JSON.stringify({
			name: "Todo",
			summary: "Verify your list [daily]; a TODO list that waits.",
			prominence: "low",
			pageLayout: "portfolio",
			status: "live",
			isOwnApp: true,
		})

		expect(parseManifest(raw).name).toBe("Todo")
	})

	it("quotes a long placeholder's start, not the whole text", () => {
		const raw = JSON.stringify({
			name: "Reckon",
			summary: `[VERIFY: ${"x".repeat(200)}]`,
			prominence: "high",
			pageLayout: "product",
			status: "live",
			isOwnApp: true,
		})

		expect(() => parseManifest(raw)).toThrow(/summary: \[VERIFY: x+…/)
	})
})

// #endregion

// #region isDraftManifest

describe("isDraftManifest", () => {
	it("is true for `isDraft: true`, even with the required flags left out", () => {
		// A draft is skipped before validation, so it can be incomplete.
		expect(
			isDraftManifest(JSON.stringify({ name: "Digest", isDraft: true }))
		).toBe(true)
	})

	it("is false when `isDraft` is false or left out", () => {
		expect(isDraftManifest(JSON.stringify({ isDraft: false }))).toBe(false)
		expect(isDraftManifest(JSON.stringify({ name: "Reckon" }))).toBe(false)
	})

	it("rejects an `isDraft` that isn't a boolean rather than guessing", () => {
		expect(() => isDraftManifest(JSON.stringify({ isDraft: "yes" }))).toThrow(
			/"isDraft" must be true or false/
		)
		expect(() => isDraftManifest(JSON.stringify({ isDraft: null }))).toThrow(
			/"isDraft" must be true or false/
		)
	})

	it("reports text that isn't a JSON object", () => {
		expect(() => isDraftManifest('{ "isDraft": ')).toThrow(/^Invalid JSON: /)
		expect(() => isDraftManifest("[]")).toThrow(
			"The manifest must be a JSON object."
		)
	})
})

describe("requiredProjectFields", () => {
	// What this guards is the projection: the write merges the result over the
	// schema's parse output, which types these fields optional, so anything else
	// riding along here would overwrite a validated field with a raw one. A
	// missing field can't reach this function — `parseManifest` rejects it
	// first, covered above.
	it("keeps only the four placement fields, `false` included", () => {
		const manifest = {
			name: "Reckon",
			summary: "A summary.",
			prominence: ProjectProminence.medium,
			pageLayout: ProjectPageLayout.portfolio,
			status: ProjectStatus.comingSoon,
			isOwnApp: false,
		}

		expect(requiredProjectFields(manifest)).toEqual({
			prominence: ProjectProminence.medium,
			pageLayout: ProjectPageLayout.portfolio,
			status: ProjectStatus.comingSoon,
			isOwnApp: false,
		})
	})
})

// #endregion

// #region contentHashFor

describe("contentHashFor", () => {
	it("derives the same hash for the same bytes (idempotent)", () => {
		const bytes = new Uint8Array([1, 2, 3, 4])
		// The dedupe contract is "same bytes → same hash → same key → reuse";
		// without this, a re-import of an unchanged image could re-upload.
		expect(contentHashFor(bytes)).toBe(
			contentHashFor(new Uint8Array([1, 2, 3, 4]))
		)
	})

	it("derives different hashes for different bytes", () => {
		expect(contentHashFor(new Uint8Array([1, 2, 3]))).not.toBe(
			contentHashFor(new Uint8Array([1, 2, 4]))
		)
	})

	it("returns a 16-char hex slice", () => {
		const hash = contentHashFor(new Uint8Array([0]))
		// 64 bits keeps the birthday bound far beyond any realistic image count;
		// a shorter slice would raise silent-collision risk.
		expect(hash).toMatch(/^[0-9a-f]{16}$/)
	})
})

// #endregion

// #region blobKeyFor

describe("blobKeyFor", () => {
	const HASH = "abc123def456"

	it("produces the same key for the same slug, path, and hash (idempotent)", () => {
		// The other half of the cache-busting contract: unchanged content must
		// resolve to a stable key so a re-import reuses the blob rather than
		// uploading a duplicate.
		expect(blobKeyFor("reckon", "icon.png", HASH)).toBe(
			blobKeyFor("reckon", "icon.png", HASH)
		)
	})

	it("bakes the content hash into the filename under projects/<slug>/", () => {
		expect(blobKeyFor("reckon", "icon.png", HASH)).toBe(
			"projects/reckon/abc123def456-icon.png"
		)
	})

	it("preserves subfolders, hashing only the filename", () => {
		expect(blobKeyFor("reckon", "shots/1.png", HASH)).toBe(
			"projects/reckon/shots/abc123def456-1.png"
		)
	})

	it("sanitises segments and drops leading-dot segments", () => {
		expect(blobKeyFor("reckon", "./shots/my shot.png", HASH)).toBe(
			"projects/reckon/shots/abc123def456-my-shot.png"
		)
	})

	it("strips traversal segments so the key can't escape the namespace", () => {
		expect(blobKeyFor("reckon", "../../etc/passwd", HASH)).toBe(
			"projects/reckon/etc/abc123def456-passwd"
		)
	})

	it("changes the key when the content hash changes (cache-busting)", () => {
		expect(blobKeyFor("reckon", "icon.png", "aaaa")).not.toBe(
			blobKeyFor("reckon", "icon.png", "bbbb")
		)
	})

	it("throws when nothing usable remains", () => {
		expect(() => blobKeyFor("reckon", "///", HASH)).toThrow(
			/no usable segments/i
		)
		expect(() => blobKeyFor("reckon", ".", HASH)).toThrow(/no usable segments/i)
	})
})

// #endregion

// #region blobPrefixFor

describe("blobPrefixFor", () => {
	it("returns the project's key prefix with a trailing slash", () => {
		expect(blobPrefixFor("reckon")).toBe("projects/reckon/")
	})

	it("prefixes every key blobKeyFor produces for the same slug", () => {
		const key = blobKeyFor("continuum", "sections/1.png", "abc123")
		expect(key.startsWith(blobPrefixFor("continuum"))).toBe(true)
	})
})

// #endregion

// #region syntheticBlobUrl

describe("syntheticBlobUrl", () => {
	it("produces a valid https URL embedding the blob key", () => {
		const url = syntheticBlobUrl("reckon", "shots/1.png")
		expect(url).toBe("https://blob.local/projects/reckon/shots/1.png")
		// Must parse as a real URL — it stands in for a hosted image during
		// schema validation, which requires an http(s) URL.
		expect(() => new URL(url)).not.toThrow()
		expect(url.startsWith("https://")).toBe(true)
	})

	it("shares the projects/<slug>/<dirs>/ prefix with the real blob key", () => {
		// The two constructions are independent (validation runs before any
		// upload, so it can't know the content hash) but must agree on the
		// directory prefix — a desync would land uploads under a different path
		// than the one validation approved. `blobPrefixFor` covers the slug
		// root; this locks the per-image directory segment too.
		const synthetic = syntheticBlobUrl("reckon", "shots/1.png")
		const real = blobKeyFor("reckon", "shots/1.png", "deadbeef")
		// Strip the synthetic origin to compare blob-key paths directly.
		const syntheticKey = synthetic.replace("https://blob.local/", "")
		const dir = "projects/reckon/shots/"

		expect(syntheticKey.startsWith(dir)).toBe(true)
		expect(real.startsWith(dir)).toBe(true)
	})
})

// #endregion

// #region placeholderBlobUrl

describe("placeholderBlobUrl", () => {
	it("makes a well-formed https URL whose path is the key", () => {
		const url = placeholderBlobUrl("posts/tech/my-post/abc-shot.png")

		expect(new URL(url).pathname).toBe("/posts/tech/my-post/abc-shot.png")
		expect(url.startsWith("https://")).toBe(true)
	})

	it("uses the host syntheticBlobUrl uses, so there is one placeholder host", () => {
		const synthetic = new URL(syntheticBlobUrl("reckon", "icon.png"))
		const placeholder = new URL(placeholderBlobUrl("posts/tech/p/a.png"))

		expect(placeholder.origin).toBe(synthetic.origin)
	})
})

// #endregion

// #region listManifestImagePaths

describe("listManifestImagePaths", () => {
	it("collects icon, cardImage, ogImage, hero, and section image local refs in order", () => {
		const manifest: ProjectManifest = {
			name: "Reckon",
			icon: "./icon.png",
			cardImage: "./card.png",
			ogImage: "./og.png",
			heroImage: "./hero.png",
			sections: [
				{ title: "A", description: "a", images: [{ url: "./a1.png" }] },
				{ title: "B", description: "b", images: [{ url: "./b1.png" }] },
			],
		}
		expect(listManifestImagePaths(manifest)).toEqual([
			"./icon.png",
			"./card.png",
			"./og.png",
			"./hero.png",
			"./a1.png",
			"./b1.png",
		])
	})

	it("skips already-hosted URLs and null refs", () => {
		const manifest: ProjectManifest = {
			name: "Reckon",
			icon: "https://cdn.example.com/icon.png",
			heroImage: null,
			sections: [
				{
					title: "A",
					description: "a",
					images: [
						{ url: "./a1.png" },
						{ url: "https://cdn.example.com/a2.png" },
					],
				},
			],
		}
		expect(listManifestImagePaths(manifest)).toEqual(["./a1.png"])
	})

	it("dedupes a file referenced more than once", () => {
		const manifest: ProjectManifest = {
			name: "Reckon",
			icon: "./shared.png",
			sections: [
				{ title: "A", description: "a", images: [{ url: "./shared.png" }] },
			],
		}
		expect(listManifestImagePaths(manifest)).toEqual(["./shared.png"])
	})

	it("collects step images, so they get uploaded", () => {
		const manifest: ProjectManifest = {
			name: "Digest",
			sections: [
				{
					kind: "steps",
					title: "How it works",
					items: [
						{
							title: "Log",
							description: "l",
							images: [{ url: "./log-1.png" }, { url: "./log-2.png" }],
						},
						{ title: "Feel", description: "f" },
						{
							title: "Wait",
							description: "w",
							images: [{ url: "./wait.png" }],
						},
					],
				},
			],
		}
		expect(listManifestImagePaths(manifest)).toEqual([
			"./log-1.png",
			"./log-2.png",
			"./wait.png",
		])
	})
})

// #endregion

// #region projectImageUrls

describe("projectImageUrls", () => {
	it("collects every image a project names, top level and sections", () => {
		expect(
			projectImageUrls({
				icon: "icon",
				cardImage: "card",
				ogImage: "og",
				heroImage: "hero",
				sections: [
					{ images: [{ url: "a" }], items: [{ images: [{ url: "a1" }] }] },
					{ images: [{ url: "b" }] },
				],
			})
		).toEqual(new Set(["icon", "card", "og", "hero", "a", "a1", "b"]))
	})

	it("leaves out the images a project doesn't set", () => {
		expect(
			projectImageUrls({ icon: null, cardImage: "", heroImage: "hero" })
		).toEqual(new Set(["hero"]))
	})
})

// #endregion

// #region forEachSectionImage

describe("forEachSectionImage", () => {
	it("visits each section's own images, then its steps' images, in page order", () => {
		const visited: string[] = []

		forEachSectionImage(
			[
				{ images: [{ url: "a" }] },
				{
					items: [{ images: [{ url: "b1" }, { url: "b2" }] }, {}],
				},
				{ images: [{ url: "c" }], items: [{ images: [{ url: "c1" }] }] },
			],
			(image) => visited.push(image.url)
		)

		expect(visited).toEqual(["a", "b1", "b2", "c", "c1"])
	})

	it("visits nothing for no sections", () => {
		const visited: string[] = []

		forEachSectionImage(undefined, (image) => visited.push(image.url))

		expect(visited).toEqual([])
	})
})

// #endregion

// #region resolveManifestImageRefs

describe("resolveManifestImageRefs", () => {
	it("replaces local refs while leaving hosted URLs and null untouched", () => {
		const manifest: ProjectManifest = {
			name: "Reckon",
			icon: "./icon.png",
			cardImage: "./card.png",
			ogImage: "./og.png",
			heroImage: null,
			sections: [
				{
					title: "A",
					description: "a",
					sortOrder: 1,
					images: [
						{ url: "./a1.png", caption: "shot", sortOrder: 2 },
						{ url: "https://cdn.example.com/a2.png" },
					],
				},
			],
		}

		const resolved = resolveManifestImageRefs(
			manifest,
			(path) => `https://blob/${path.replace("./", "")}`
		)

		expect(resolved.icon).toBe("https://blob/icon.png")
		expect(resolved.cardImage).toBe("https://blob/card.png")
		expect(resolved.ogImage).toBe("https://blob/og.png")
		expect(resolved.heroImage).toBeNull()
		expect(resolved.sections?.[0].images?.[0]).toEqual({
			url: "https://blob/a1.png",
			caption: "shot",
			sortOrder: 2,
		})
		// Already-hosted URL passes through verbatim.
		expect(resolved.sections?.[0].images?.[1].url).toBe(
			"https://cdn.example.com/a2.png"
		)
	})

	it("does not mutate the original manifest", () => {
		const manifest: ProjectManifest = {
			name: "Reckon",
			icon: "./icon.png",
			sections: [
				{ title: "A", description: "a", images: [{ url: "./a1.png" }] },
				{
					kind: "steps",
					title: "How",
					items: [
						{ title: "Log", description: "l", images: [{ url: "./log.png" }] },
					],
				},
			],
		}

		resolveManifestImageRefs(manifest, () => "https://blob/x.png")

		expect(manifest.icon).toBe("./icon.png")
		expect(manifest.sections?.[0].images?.[0].url).toBe("./a1.png")
		// The import resolves the same manifest twice, synthetic URLs first.
		expect(manifest.sections?.[1].items?.[0].images?.[0].url).toBe("./log.png")
	})

	it("replaces step image refs, leaving hosted ones and the rest of the step as they were", () => {
		const manifest: ProjectManifest = {
			name: "Digest",
			sections: [
				{
					kind: "steps",
					title: "How it works",
					items: [
						{
							title: "Log",
							description: "l",
							images: [
								{ url: "./log.png", caption: null, sortOrder: 0 },
								{ url: "https://cdn.example.com/hosted.png" },
							],
						},
					],
				},
			],
		}

		const resolved = resolveManifestImageRefs(
			manifest,
			(path) => `https://blob/${path.replace("./", "")}`
		)

		expect(resolved.sections?.[0].items?.[0]).toEqual({
			title: "Log",
			description: "l",
			images: [
				{ url: "https://blob/log.png", caption: null, sortOrder: 0 },
				{ url: "https://cdn.example.com/hosted.png" },
			],
		})
	})

	it("carries FAQs through untouched (they hold no image refs)", () => {
		const manifest: ProjectManifest = {
			name: "Reckon",
			icon: "./icon.png",
			faqs: [{ question: "Is it free?", answer: "Yes.", sortOrder: 0 }],
		}

		const resolved = resolveManifestImageRefs(
			manifest,
			() => "https://blob/icon.png"
		)

		expect(resolved.faqs).toEqual([
			{ question: "Is it free?", answer: "Yes.", sortOrder: 0 },
		])
	})
})

// #endregion

// #region draftManifestSlug / describeDraftSkip

describe("draftManifestSlug", () => {
	it("reads the slug of a draft that names one", () => {
		expect(
			draftManifestSlug(JSON.stringify({ isDraft: true, slug: "digest" }))
		).toBe("digest")
	})

	it.each([
		["no slug", { isDraft: true }],
		["a slug that isn't a string", { isDraft: true, slug: 7 }],
		["a slug that can't be one", { isDraft: true, slug: "Not A Slug" }],
		["an empty slug", { isDraft: true, slug: "" }],
	])(
		"is null for a draft with %s, which skips validation",
		(_case, manifest) => {
			expect(draftManifestSlug(JSON.stringify(manifest))).toBeNull()
		}
	)
})

describe("describeDraftSkip", () => {
	it("says only that the draft is skipped when nothing is live at its slug", () => {
		expect(describeDraftSkip("digest", "project.json", null)).toBe(
			'digest  draft, skipped (remove "isDraft" from project.json to import)'
		)
	})

	it("says the live page stays live, so the skip doesn't read as hidden", () => {
		expect(describeDraftSkip("digest", "project.json", "digest")).toBe(
			'digest  draft, skipped (remove "isDraft" from project.json to import). /projects/digest is already live and stays live: a draft doesn\'t unpublish it'
		)
	})
})

// #endregion

// #region changedColumns

describe("changedColumns", () => {
	const keys = ["name", "heroEyebrow", "sortOrder", "isOwnApp"] as const

	it("names the columns whose stored value the import replaces, in key order", () => {
		expect(
			changedColumns(
				{ name: "Digest", heroEyebrow: "Edited", sortOrder: 2, isOwnApp: true },
				{
					name: "Digest",
					heroEyebrow: "Manifest",
					sortOrder: 0,
					isOwnApp: true,
				},
				keys
			)
		).toEqual(["heroEyebrow", "sortOrder"])
	})

	it("names a column the import clears", () => {
		expect(
			changedColumns(
				{ heroEyebrow: "Edited in the admin" },
				{ heroEyebrow: null },
				keys
			)
		).toEqual(["heroEyebrow"])
	})

	it("reads absent and null as the same value", () => {
		expect(changedColumns({ heroEyebrow: null }, {}, keys)).toEqual([])
	})

	it("names nothing when every value matches", () => {
		const row = {
			name: "Digest",
			heroEyebrow: null,
			sortOrder: 1,
			isOwnApp: false,
		}

		expect(changedColumns(row, { ...row }, keys)).toEqual([])
	})

	it("treats false and 0 as values, not as absent", () => {
		expect(changedColumns({ isOwnApp: false, sortOrder: 0 }, {}, keys)).toEqual(
			["sortOrder", "isOwnApp"]
		)
	})
})

describe("changedColumns with a list", () => {
	it("compares the values, not the array", () => {
		const keys = ["platformTags"] as const

		expect(
			changedColumns(
				{ platformTags: ["iOS", "iPad"] },
				{ platformTags: ["iOS", "iPad"] },
				keys
			)
		).toEqual([])
		expect(
			changedColumns(
				{ platformTags: ["iOS", "iPad"] },
				{ platformTags: ["iOS"] },
				keys
			)
		).toEqual(["platformTags"])
	})
})

describe("hasSameContent", () => {
	const stored = {
		id: 1,
		name: "Reckon",
		updatedAt: new Date("2026-01-01"),
		offers: [{ name: "Monthly", price: "2" }],
		sections: [
			{ id: 5, projectId: 1, title: "Why", images: [{ id: 9, url: "a" }] },
		],
	}
	const rewritten = {
		id: 2,
		name: "Reckon",
		updatedAt: new Date("2026-12-22"),
		// Another key order, which the JSON column doesn't keep.
		offers: [{ price: "2", name: "Monthly" }],
		sections: [
			{ id: 6, projectId: 2, title: "Why", images: [{ id: 10, url: "a" }] },
		],
	}

	it("ignores what the database gives each row", () => {
		expect(hasSameContent(stored, rewritten)).toBe(true)
	})

	it("sees a change deep in a section", () => {
		const edited = structuredClone(rewritten)
		edited.sections[0].images[0].url = "b"

		expect(hasSameContent(stored, edited)).toBe(false)
	})

	it("sees an added section", () => {
		const longer = {
			...rewritten,
			sections: [...rewritten.sections, ...rewritten.sections],
		}

		expect(hasSameContent(stored, longer)).toBe(false)
	})
})

describe("parseResolvedManifest", () => {
	const manifest = {
		name: "Reckon",
		slug: "reckon",
		summary: "A summary.",
		bucket: "iOS",
		platformTags: ["iOS"],
		sections: [
			{ kind: "text", layout: "stacked", title: "Why", description: "Text." },
		],
	}

	/** Loosely typed, as a manifest is: these are the author's mistakes. */
	function parse(overrides: Record<string, unknown>) {
		return parseResolvedManifest({
			...manifest,
			...overrides,
		} as unknown as ProjectManifest)
	}

	it("returns the parsed data when every key is known", () => {
		expect(parse({ heroHeadline: " Hi " })).toMatchObject({
			name: "Reckon",
			heroHeadline: "Hi",
		})
	})

	it("refuses a misspelled field and names it", () => {
		// Dropped, it would clear the stored headline.
		expect(() => parse({ heroHeadlin: "Hi" })).toThrow(/sets heroHeadlin,/)
	})

	it("names an unknown key inside a section by its path", () => {
		const [section] = manifest.sections

		expect(() =>
			parse({ sections: [{ ...section, subtitle: "Dropped" }] })
		).toThrow(/sets sections\[0\]\.subtitle,/)
	})

	it("allows `isDraft: false`, which only the script reads", () => {
		expect(() => parse({ isDraft: false })).not.toThrow()
	})
})

describe("ADMIN_EDITED_PROJECT_COLUMNS", () => {
	it("covers the bucket and the tags, which the admin form edits", () => {
		expect(ADMIN_EDITED_PROJECT_COLUMNS).toEqual(
			expect.arrayContaining(["bucket", "platformTags"])
		)
	})

	it("covers every product-page text field, which the admin form and the manifest both write", () => {
		expect(ADMIN_EDITED_PROJECT_COLUMNS).toEqual(
			expect.arrayContaining([...PRODUCT_PAGE_TEXT_KEYS])
		)
	})
})

// #endregion
