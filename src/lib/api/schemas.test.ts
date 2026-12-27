import { describe, expect, it } from "vitest"
import { PlatformBucket, PlatformTag } from "@/generated/prisma/enums"
import {
	guideCreateSchema,
	guideTopicCreateSchema,
	guideTopicUpdateSchema,
	guideUpdateSchema,
	loginSchema,
	postCreateSchema,
	postFileSchema,
	postUpdateSchema,
	projectCreateSchema,
	projectUpdateSchema,
} from "@/lib/api/schemas"
import { DESCRIPTION_MAX_CHARS } from "@/lib/content/descriptionRules"
import { deriveDescription } from "@/lib/content/markdown"
import { createSlug } from "@/lib/utils/format"
import { GREEN_BAND_THEME } from "@/test/fixtures"

// #region httpUrl (tested indirectly through schema fields that use it)

describe("httpUrl validator (via imageUrl)", () => {
	const base = {
		title: "T",
		slug: "t",
		body: "B",
		datetime: "2025-01-01-1200",
	}

	it("accepts http:// URLs", () => {
		const result = postCreateSchema.safeParse({
			...base,
			imageUrl: "http://example.com/img.png",
		})
		expect(result.success).toBe(true)
	})

	it("accepts https:// URLs", () => {
		const result = postCreateSchema.safeParse({
			...base,
			imageUrl: "https://example.com/img.png",
		})
		expect(result.success).toBe(true)
	})

	it.each([
		["javascript: URLs", "javascript:alert(1)"],
		["data: URLs", "data:text/html,<h1>hi</h1>"],
		// eslint-disable-next-line sonarjs/no-clear-text-protocols -- rejecting ftp:// is the behavior under test, not a real request.
		["ftp:// URLs", "ftp://files.example.com/file.txt"],
		["a plain string with no protocol", "example.com/img.png"],
	])("rejects %s", (_label, imageUrl) => {
		const result = postCreateSchema.safeParse({ ...base, imageUrl })
		expect(result.success).toBe(false)
	})
})

// #endregion

// #region postCreateSchema

describe("postCreateSchema", () => {
	const valid = {
		title: "My Post",
		slug: "my-post",
		body: "Some content here.",
		datetime: "2025-06-01-0900",
	}

	it("accepts a minimal valid payload", () => {
		expect(postCreateSchema.safeParse(valid).success).toBe(true)
	})

	it("accepts a fully-populated payload", () => {
		const result = postCreateSchema.safeParse({
			...valid,
			description: "A short description.",
			imageUrl: "https://example.com/hero.png",
			section: "life",
			published: false,
		})
		expect(result.success).toBe(true)
	})

	it("rejects when title is missing", () => {
		const { title: _, ...rest } = valid
		expect(postCreateSchema.safeParse(rest).success).toBe(false)
	})

	it("rejects when body is missing", () => {
		const { body: _, ...rest } = valid
		expect(postCreateSchema.safeParse(rest).success).toBe(false)
	})

	it("rejects when datetime is missing", () => {
		const { datetime: _, ...rest } = valid
		expect(postCreateSchema.safeParse(rest).success).toBe(false)
	})

	it.each([
		// The right shape, but no such day or time.
		"2025-02-30-0900",
		"2025-02-29-0900",
		"2025-13-01-0900",
		"2025-00-01-0900",
		"2025-01-01-2400",
		"2025-01-01-0960",
		"garbage",
		"2025-01-01",
		"2025-01-01-25:00",
		"2025-1-1-0000",
		"25-01-01-0000",
	])("rejects malformed datetime %s", (datetime) => {
		// postDatetimeToISO returns null on malformed values; the schema catches
		// these at write time so invalid datetimes don't reach the DB at all.
		expect(postCreateSchema.safeParse({ ...valid, datetime }).success).toBe(
			false
		)
	})

	it.each(["2024-02-29-0000", "2025-12-31-2359", "2025-03-30-0330"])(
		"accepts the real datetime %s",
		(datetime) => {
			expect(postCreateSchema.safeParse({ ...valid, datetime }).success).toBe(
				true
			)
		}
	)

	it("rejects an empty title", () => {
		expect(postCreateSchema.safeParse({ ...valid, title: "" }).success).toBe(
			false
		)
	})

	it("rejects a title of only whitespace", () => {
		expect(postCreateSchema.safeParse({ ...valid, title: "   " }).success).toBe(
			false
		)
	})

	it.each([
		// The slug is authored, so a title no longer has to produce one. An
		// all-CJK title used to fail here with a message about punctuation.
		["all punctuation", "!!!???"],
		["CJK", "日本語のタイトル"],
	])("accepts a title that slugs to nothing (%s)", (_label, title) => {
		expect(postCreateSchema.safeParse({ ...valid, title }).success).toBe(true)
	})

	it("rejects when slug is missing", () => {
		const { slug: _, ...rest } = valid
		expect(postCreateSchema.safeParse(rest).success).toBe(false)
	})

	it.each(["My Post", "my--post", "-post", "my_post", "x".repeat(101)])(
		"rejects the non-canonical slug %j instead of rewriting it",
		(slug) => {
			expect(postCreateSchema.safeParse({ ...valid, slug }).success).toBe(false)
		}
	)

	it("rejects an empty body", () => {
		expect(postCreateSchema.safeParse({ ...valid, body: "" }).success).toBe(
			false
		)
	})

	it("rejects an invalid section value", () => {
		expect(
			postCreateSchema.safeParse({ ...valid, section: "food" }).success
		).toBe(false)
	})

	it("accepts imageUrl as null", () => {
		expect(
			postCreateSchema.safeParse({ ...valid, imageUrl: null }).success
		).toBe(true)
	})
})

// #endregion

// #region postUpdateSchema

describe("postUpdateSchema", () => {
	it("accepts an empty object (all fields optional)", () => {
		expect(postUpdateSchema.safeParse({}).success).toBe(true)
	})

	it("accepts a partial update with only title", () => {
		expect(postUpdateSchema.safeParse({ title: "New title" }).success).toBe(
			true
		)
	})

	it("strips a slug, so an update can't move the post's URL", () => {
		const result = postUpdateSchema.safeParse({
			title: "New title",
			slug: "new-title",
		})

		expect(result.success).toBe(true)
		expect(result.data).not.toHaveProperty("slug")
	})

	it("still rejects an invalid imageUrl in a partial update", () => {
		expect(
			postUpdateSchema.safeParse({ imageUrl: "javascript:void(0)" }).success
		).toBe(false)
	})
})

// #endregion

// #region guideCreateSchema

describe("guideCreateSchema", () => {
	const valid = {
		slug: "how-to-keep-a-decision-journal",
		title: "How to keep a decision journal",
		description: "What to write down before an outcome exists, and why.",
		body: "Body markdown.",
	}

	it("accepts a minimal valid guide", () => {
		expect(guideCreateSchema.safeParse(valid).success).toBe(true)
	})

	it("accepts the full optional set", () => {
		const result = guideCreateSchema.safeParse({
			...valid,
			projectSlug: "reckon",
			topicId: 3,
			sortOrder: 2,
			published: false,
		})
		expect(result.success).toBe(true)
	})

	it("requires a slug — it is authored, never derived from the title", () => {
		const { slug, ...withoutSlug } = valid
		expect(slug).toBeDefined()
		expect(guideCreateSchema.safeParse(withoutSlug).success).toBe(false)
	})

	it("requires a description — every guide has a meta/OG/preview surface", () => {
		const { description, ...withoutDescription } = valid
		expect(description).toBeDefined()
		expect(guideCreateSchema.safeParse(withoutDescription).success).toBe(false)
	})

	it("rejects an empty body", () => {
		expect(guideCreateSchema.safeParse({ ...valid, body: "" }).success).toBe(
			false
		)
	})

	it("allows a null projectSlug for a non-product guide", () => {
		const result = guideCreateSchema.safeParse({ ...valid, projectSlug: null })
		expect(result.success).toBe(true)
	})

	it("allows a null topicId for an ungrouped guide", () => {
		const result = guideCreateSchema.safeParse({ ...valid, topicId: null })
		expect(result.success).toBe(true)
	})

	it("rejects a zero or negative topicId", () => {
		expect(guideCreateSchema.safeParse({ ...valid, topicId: 0 }).success).toBe(
			false
		)
		expect(guideCreateSchema.safeParse({ ...valid, topicId: -1 }).success).toBe(
			false
		)
	})

	it("rejects a non-integer sortOrder", () => {
		expect(
			guideCreateSchema.safeParse({ ...valid, sortOrder: 1.5 }).success
		).toBe(false)
	})

	it("rejects a negative sortOrder", () => {
		expect(
			guideCreateSchema.safeParse({ ...valid, sortOrder: -1 }).success
		).toBe(false)
	})

	it("accepts a description at exactly the 160-char SERP cap", () => {
		const result = guideCreateSchema.safeParse({
			...valid,
			description: "d".repeat(160),
		})
		expect(result.success).toBe(true)
	})

	it("rejects a description one char over the cap", () => {
		const result = guideCreateSchema.safeParse({
			...valid,
			description: "d".repeat(161),
		})
		expect(result.success).toBe(false)
	})

	it("rejects a title over 200 chars", () => {
		expect(
			guideCreateSchema.safeParse({ ...valid, title: "t".repeat(201) }).success
		).toBe(false)
	})
})

// #endregion

// #region canonical slug validation

describe("guideCreateSchema — canonical slug form", () => {
	const base = {
		title: "T",
		description: "D",
		body: "B",
	}

	function parseSlug(slug: string) {
		return guideCreateSchema.safeParse({ ...base, slug }).success
	}

	it.each([
		["single word", "guides"],
		["hyphenated words", "how-to-keep-a-decision-journal"],
		["digits", "top-10-mistakes"],
		["all digits", "2026"],
	])("accepts %s", (_label, slug) => {
		expect(parseSlug(slug)).toBe(true)
	})

	it.each([
		["uppercase", "How-To"],
		["a leading hyphen", "-leading"],
		["a trailing hyphen", "trailing-"],
		["a doubled hyphen", "double--hyphen"],
		["spaces", "with spaces"],
		["an underscore", "with_underscore"],
		["a slash", "nested/path"],
		["a dot", "file.md"],
		["an accented letter", "café"],
		["an empty string", ""],
	])("rejects %s", (_label, slug) => {
		expect(parseSlug(slug)).toBe(false)
	})

	it("rejects a slug over 100 chars", () => {
		expect(parseSlug("a".repeat(101))).toBe(false)
	})

	// The validator's contract: it accepts exactly what `createSlug` emits, so a
	// slug that survives normalization is always writable, and one that doesn't
	// is a loud error rather than a silent rewrite.
	it.each([
		"How to keep a decision journal",
		"Do decision journals work?",
		"C++ & Rust: a comparison",
		"Café — naïve résumé",
	])("accepts whatever createSlug emits for %j", (title) => {
		expect(parseSlug(createSlug(title))).toBe(true)
	})

	it("rejects a projectSlug that is not canonical", () => {
		const result = guideCreateSchema.safeParse({
			...base,
			slug: "fine",
			projectSlug: "Not Canonical",
		})
		expect(result.success).toBe(false)
	})
})

// #endregion

// #region guideUpdateSchema

describe("guideUpdateSchema", () => {
	it("accepts an empty object", () => {
		expect(guideUpdateSchema.safeParse({}).success).toBe(true)
	})

	it("accepts a single field", () => {
		expect(guideUpdateSchema.safeParse({ title: "New title" }).success).toBe(
			true
		)
	})

	it("still validates the fields it is given", () => {
		expect(guideUpdateSchema.safeParse({ slug: "Not Canonical" }).success).toBe(
			false
		)
	})
})

// #endregion

// #region guideTopicCreateSchema

describe("guideTopicCreateSchema", () => {
	const valid = {
		slug: "making-better-decisions",
		title: "Making better decisions",
		shortDescription: "A method for judging your own calls honestly.",
		description: "Hub body markdown.",
	}

	it("accepts a minimal valid topic", () => {
		expect(guideTopicCreateSchema.safeParse(valid).success).toBe(true)
	})

	it("accepts a project and publish state", () => {
		const result = guideTopicCreateSchema.safeParse({
			...valid,
			projectSlug: "reckon",
			published: false,
		})
		expect(result.success).toBe(true)
	})

	it("requires a shortDescription — it is the project-page blurb", () => {
		const { shortDescription, ...without } = valid
		expect(shortDescription).toBeDefined()
		expect(guideTopicCreateSchema.safeParse(without).success).toBe(false)
	})

	it("requires a hub body", () => {
		expect(
			guideTopicCreateSchema.safeParse({ ...valid, description: "" }).success
		).toBe(false)
	})

	it("accepts a shortDescription at exactly 300 chars", () => {
		const result = guideTopicCreateSchema.safeParse({
			...valid,
			shortDescription: "s".repeat(300),
		})
		expect(result.success).toBe(true)
	})

	it("rejects a shortDescription one char over", () => {
		const result = guideTopicCreateSchema.safeParse({
			...valid,
			shortDescription: "s".repeat(301),
		})
		expect(result.success).toBe(false)
	})

	it("rejects a hub body or a shortDescription of spaces only", () => {
		expect(
			guideTopicCreateSchema.safeParse({ ...valid, description: " \n " }).error
				?.issues[0].message
		).toBe("The hub body is empty")
		expect(
			guideTopicCreateSchema.safeParse({ ...valid, shortDescription: "  " })
				.success
		).toBe(false)
	})

	it("rejects a non-canonical slug", () => {
		expect(
			guideTopicCreateSchema.safeParse({ ...valid, slug: "Making Better" })
				.success
		).toBe(false)
	})
})

// #endregion

// #region guideTopicUpdateSchema

describe("guideTopicUpdateSchema", () => {
	it("accepts an empty object", () => {
		expect(guideTopicUpdateSchema.safeParse({}).success).toBe(true)
	})

	it("still validates the fields it is given", () => {
		expect(
			guideTopicUpdateSchema.safeParse({ shortDescription: "" }).success
		).toBe(false)
	})
})

// #endregion

// #region projectCreateSchema

describe("projectCreateSchema", () => {
	const valid = {
		name: "My App",
		slug: "my-app",
		summary: "An app that does things.",
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
	}

	it("accepts a minimal valid payload", () => {
		expect(projectCreateSchema.safeParse(valid).success).toBe(true)
	})

	it("takes isOwnApp as an optional boolean and nothing else", () => {
		expect(
			projectCreateSchema.safeParse({ ...valid, isOwnApp: true }).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({ ...valid, isOwnApp: "yes" }).success
		).toBe(false)
	})

	it.each(["high", "medium", "low"])("takes prominence %s", (prominence) => {
		const result = projectCreateSchema.safeParse({ ...valid, prominence })

		expect(result.success && result.data.prominence).toBe(prominence)
	})

	it.each(["product", "portfolio"])("takes page layout %s", (pageLayout) => {
		const result = projectCreateSchema.safeParse({ ...valid, pageLayout })

		expect(result.success && result.data.pageLayout).toBe(pageLayout)
	})

	it.each(["comingSoon", "live", "discontinued"])(
		"takes status %s",
		(status) => {
			const result = projectCreateSchema.safeParse({ ...valid, status })

			expect(result.success && result.data.status).toBe(status)
		}
	)

	it.each([
		["prominence", "featured"],
		["prominence", "High"],
		["prominence", true],
		["pageLayout", "magazine"],
		["pageLayout", null],
		["status", "coming soon"],
		["status", "Live"],
		["status", true],
		["status", null],
	])("rejects %s set to %j", (key, value) => {
		expect(
			projectCreateSchema.safeParse({ ...valid, [key]: value }).success
		).toBe(false)
	})

	it("leaves prominence, page layout and status unset when they're omitted, for the route to default", () => {
		const result = projectCreateSchema.safeParse(valid)

		expect(result.success && result.data.prominence).toBeUndefined()
		expect(result.success && result.data.pageLayout).toBeUndefined()
		expect(result.success && result.data.status).toBeUndefined()
	})

	// The old flag is no longer a field: Zod strips it, so a stale client can't
	// smuggle it into the write.
	it("drops a stale isDiscontinued from the parsed payload", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			isDiscontinued: true,
		})

		expect(result.success).toBe(true)
		expect(result.success && result.data).not.toHaveProperty("isDiscontinued")
	})

	it("accepts a fully-populated payload with sections and links", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			role: "Developer",
			accentColor: "#6366f1",
			icon: "https://example.com/icon.png",
			heroImage: "https://example.com/hero.png",
			prominence: "high",
			pageLayout: "product",
			status: "comingSoon",
			isOwnApp: true,
			date: "2024",
			sortOrder: 1,
			sections: [
				{
					title: "Overview",
					description: "The main overview section.",
					sortOrder: 0,
					kind: "text",
					layout: "stacked",
					images: [
						{
							url: "https://example.com/screenshot.png",
							caption: "Main screen",
							sortOrder: 0,
						},
					],
				},
			],
			links: [
				{ label: "App Store", url: "https://apps.apple.com/app", sortOrder: 0 },
			],
			faqs: [
				{
					question: "Is it free?",
					answer: "Yes, with **markdown** support.",
					sortOrder: 0,
				},
			],
		})
		expect(result.success).toBe(true)
	})

	it("rejects a FAQ with an empty question", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			faqs: [{ question: "", answer: "An answer." }],
		})
		expect(result.success).toBe(false)
	})

	it("rejects a FAQ with an empty answer", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			faqs: [{ question: "A question?", answer: "" }],
		})
		expect(result.success).toBe(false)
	})

	it("rejects a FAQ question over the 300-char cap", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			faqs: [{ question: "q".repeat(301), answer: "An answer." }],
		})
		expect(result.success).toBe(false)
	})

	it("accepts metaTitle, keywords, and offers", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			metaTitle: "1:1 notes for managers (Mac)",
			keywords: ["1:1 notes app", "manager notes app"],
			offers: [
				{
					name: "Monthly",
					price: "12.00",
					priceCurrency: "USD",
					billingPeriod: "P1M",
					sortOrder: 1,
				},
				{ name: "Lifetime", price: "249.00", priceCurrency: "USD" },
			],
		})
		expect(result.success).toBe(true)
	})

	it("rejects a metaTitle over the 60-char cap", () => {
		expect(
			projectCreateSchema.safeParse({ ...valid, metaTitle: "x".repeat(61) })
				.success
		).toBe(false)
	})

	it("rejects more than 10 keywords", () => {
		expect(
			projectCreateSchema.safeParse({
				...valid,
				keywords: Array.from({ length: 11 }, (_, i) => `kw${i}`),
			}).success
		).toBe(false)
	})

	it("rejects an offer with a non-3-letter currency code", () => {
		expect(
			projectCreateSchema.safeParse({
				...valid,
				offers: [{ name: "Monthly", price: "12.00", priceCurrency: "US" }],
			}).success
		).toBe(false)
	})

	it.each(["US$", "usd", "Usd", "US D", "€UR"])(
		"rejects the currency %j, which would crash the price's render",
		(priceCurrency) => {
			const result = projectCreateSchema.safeParse({
				...valid,
				offers: [{ name: "Monthly", price: "12.00", priceCurrency }],
			})

			expect(result.success).toBe(false)
			expect(result.error?.issues[0].path).toEqual([
				"offers",
				0,
				"priceCurrency",
			])
		}
	)

	it.each(["P1M", "P3M", "P1Y", "P2W", "P7D", "P12M"])(
		"accepts the billing period %s",
		(billingPeriod) => {
			expect(
				projectCreateSchema.safeParse({
					...valid,
					offers: [
						{
							name: "Plan",
							price: "12.00",
							priceCurrency: "USD",
							billingPeriod,
						},
					],
				}).success
			).toBe(true)
		}
	)

	it.each(["", "P0M", "P1Y6M", "1M", "P1m", "monthly", "P01M"])(
		"rejects the billing period %j, which would print no label or a wrong one",
		(billingPeriod) => {
			const result = projectCreateSchema.safeParse({
				...valid,
				offers: [
					{ name: "Plan", price: "12.00", priceCurrency: "USD", billingPeriod },
				],
			})

			expect(result.success).toBe(false)
			expect(result.error?.issues[0].path).toEqual([
				"offers",
				0,
				"billingPeriod",
			])
		}
	)

	it("accepts a free offer (price '0') and a single upfront price", () => {
		expect(
			projectCreateSchema.safeParse({
				...valid,
				offers: [{ name: "Free", price: "0", priceCurrency: "USD" }],
			}).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({
				...valid,
				offers: [{ name: "App Store", price: "4.99", priceCurrency: "USD" }],
			}).success
		).toBe(true)
	})

	it("rejects a non-numeric or malformed price string", () => {
		for (const price of ["free", "12.345", "$5", "12,00", ""]) {
			expect(
				projectCreateSchema.safeParse({
					...valid,
					offers: [{ name: "Bad", price, priceCurrency: "USD" }],
				}).success
			).toBe(false)
		}
	})

	it("accepts an applicationCategory and rejects one over the 60-char cap", () => {
		expect(
			projectCreateSchema.safeParse({
				...valid,
				applicationCategory: "BusinessApplication",
			}).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({
				...valid,
				applicationCategory: "x".repeat(61),
			}).success
		).toBe(false)
	})

	it("rejects when name is missing", () => {
		const { name: _, ...rest } = valid
		expect(projectCreateSchema.safeParse(rest).success).toBe(false)
	})

	it("rejects a name of only whitespace", () => {
		expect(
			projectCreateSchema.safeParse({ ...valid, name: "   " }).success
		).toBe(false)
	})

	it.each([
		// The slug is authored, so a name no longer has to produce one.
		["all punctuation", "!!!???"],
		["CJK", "計算機"],
	])("accepts a name that slugs to nothing (%s)", (_label, name) => {
		expect(projectCreateSchema.safeParse({ ...valid, name }).success).toBe(true)
	})

	it("rejects when slug is missing", () => {
		const { slug: _, ...rest } = valid
		expect(projectCreateSchema.safeParse(rest).success).toBe(false)
	})

	it.each(["My App", "my--app", "-my-app", "my_app", "x".repeat(101)])(
		"rejects the non-canonical slug %j instead of rewriting it",
		(slug) => {
			expect(projectCreateSchema.safeParse({ ...valid, slug }).success).toBe(
				false
			)
		}
	)

	it("rejects when summary is missing", () => {
		const { summary: _, ...rest } = valid
		expect(projectCreateSchema.safeParse(rest).success).toBe(false)
	})

	it("rejects when bucket is missing", () => {
		const { bucket: _, ...rest } = valid
		expect(projectCreateSchema.safeParse(rest).success).toBe(false)
	})

	it("rejects when platformTags is missing", () => {
		const { platformTags: _, ...rest } = valid
		expect(projectCreateSchema.safeParse(rest).success).toBe(false)
	})

	it("rejects when platformTags is empty (min(1))", () => {
		expect(
			projectCreateSchema.safeParse({ ...valid, platformTags: [] }).success
		).toBe(false)
	})

	it("rejects when platformTags exceeds the max(8) cap", () => {
		// Picked nine *distinct* tags so this case fails on the cap, not the
		// duplicate-tag refine. Picker bugs that emit dupes are covered separately.
		expect(
			projectCreateSchema.safeParse({
				...valid,
				platformTags: [
					PlatformTag.iOS,
					PlatformTag.iPad,
					PlatformTag.watchOS,
					PlatformTag.Android,
					PlatformTag.macOS,
					PlatformTag.MenuBar,
					PlatformTag.Frontend,
					PlatformTag.Backend,
					PlatformTag.React,
				],
			}).success
		).toBe(false)
	})

	it("rejects duplicate tags in platformTags", () => {
		// Two iOS entries trip `compactLabel`'s 2-tag fallback path even though
		// they're semantically one tag. Reject at the schema boundary so the
		// admin sees a clean 400 instead of a confused "Multiplatform" label.
		expect(
			projectCreateSchema.safeParse({
				...valid,
				platformTags: [PlatformTag.iOS, PlatformTag.iOS],
			}).success
		).toBe(false)
	})

	it("rejects platformTags that aren't in the bucket's suggested set", () => {
		// `Web` bucket can't carry `iOS` — the picker doesn't offer it, so a
		// raw-API caller sending this combo is corrupting the invariant
		// `compactLabel` / `groupByBucket` lean on.
		expect(
			projectCreateSchema.safeParse({
				...valid,
				bucket: PlatformBucket.Web,
				platformTags: [PlatformTag.iOS],
			}).success
		).toBe(false)
	})

	it("accepts OpenSource with cross-cutting platform tags (OSS suggested = every tag)", () => {
		// `[Library, iOS]` is the canonical OSS-iOS combo — an iOS library. The
		// picker offers every tag on OpenSource by design, and the schema
		// mirrors that.
		expect(
			projectCreateSchema.safeParse({
				...valid,
				bucket: PlatformBucket.OpenSource,
				platformTags: [PlatformTag.Library, PlatformTag.iOS],
			}).success
		).toBe(true)
	})

	it("rejects an unknown bucket value", () => {
		expect(
			projectCreateSchema.safeParse({ ...valid, bucket: "Game" }).success
		).toBe(false)
	})

	it("rejects an unknown tag value", () => {
		expect(
			projectCreateSchema.safeParse({
				...valid,
				platformTags: ["Rust"],
			}).success
		).toBe(false)
	})

	it("rejects a link with an invalid URL", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			links: [{ label: "Bad link", url: "not-a-url" }],
		})
		expect(result.success).toBe(false)
	})

	it("rejects a section image with an invalid URL", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			sections: [
				{
					title: "Section",
					description: "Desc",
					kind: "text",
					layout: "stacked",
					images: [{ url: "ftp://bad.example.com/img.png" }],
				},
			],
		})
		expect(result.success).toBe(false)
	})
})

// #endregion

// #region projectUpdateSchema

describe("projectUpdateSchema", () => {
	it("accepts an empty object (all fields optional)", () => {
		expect(projectUpdateSchema.safeParse({}).success).toBe(true)
	})

	it("accepts a partial update with only name", () => {
		expect(projectUpdateSchema.safeParse({ name: "Renamed App" }).success).toBe(
			true
		)
	})

	it("trims the name on update, as on create", () => {
		const result = projectUpdateSchema.safeParse({ name: "  Renamed App  " })

		expect(result.success).toBe(true)
		expect(result.data?.name).toBe("Renamed App")
	})

	it("rejects a whitespace-only name on update", () => {
		expect(projectUpdateSchema.safeParse({ name: "   " }).success).toBe(false)
	})

	it("strips a slug, so an update can't move the project's URL", () => {
		const result = projectUpdateSchema.safeParse({
			name: "Renamed App",
			slug: "renamed-app",
		})

		expect(result.success).toBe(true)
		expect(result.data).not.toHaveProperty("slug")
	})

	it("still rejects an invalid icon URL in a partial update", () => {
		expect(
			projectUpdateSchema.safeParse({ icon: "javascript:evil()" }).success
		).toBe(false)
	})

	it("rejects platformTags: [] on update (inner min(1) carries through .partial())", () => {
		// `.partial()` only wraps each field with `.optional()`; when a value is
		// actually present, the inner `.min(1)` still runs. So an explicit
		// empty array — a "clear all tags" PUT — is rejected the same way it
		// would be on create.
		expect(projectUpdateSchema.safeParse({ platformTags: [] }).success).toBe(
			false
		)
	})

	it("rejects duplicate tags on update", () => {
		expect(
			projectUpdateSchema.safeParse({
				platformTags: [PlatformTag.iOS, PlatformTag.iOS],
			}).success
		).toBe(false)
	})

	it("rejects bucket/tag mismatch on update when both fields are present", () => {
		expect(
			projectUpdateSchema.safeParse({
				bucket: PlatformBucket.iOS,
				platformTags: [PlatformTag.Backend],
			}).success
		).toBe(false)
	})

	it("does not run coherence when only platformTags is present (no bucket to check against)", () => {
		// PUT semantics: changing only tags means the bucket on the existing
		// row stays whatever it was. The schema can't validate coherence
		// without knowing the persisted bucket, so it skips the check rather
		// than guess. The route-level read-modify-write should re-validate if
		// it ever combines partial inputs with persisted state.
		expect(
			projectUpdateSchema.safeParse({
				platformTags: [PlatformTag.iOS],
			}).success
		).toBe(true)
	})

	it("does not run coherence when only bucket is present", () => {
		expect(
			projectUpdateSchema.safeParse({ bucket: PlatformBucket.Web }).success
		).toBe(true)
	})
})

// #endregion

// #region sortOrder boundary — projectCreateSchema

describe("projectCreateSchema — sortOrder boundaries", () => {
	const valid = {
		name: "My App",
		slug: "my-app",
		summary: "An app that does things.",
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
	}

	it("rejects a negative sortOrder", () => {
		// The DB stores `sortOrder` as a dense 0-indexed sequence; a negative
		// value would cause the admin PUT path to shift every row and land the
		// new project at an out-of-range index. `.min(0)` closes the gap at the
		// schema boundary.
		expect(
			projectCreateSchema.safeParse({ ...valid, sortOrder: -1 }).success
		).toBe(false)
	})

	it("accepts a zero sortOrder", () => {
		// 0 is the first valid position — the top of the list.
		expect(
			projectCreateSchema.safeParse({ ...valid, sortOrder: 0 }).success
		).toBe(true)
	})

	it("rejects a non-integer sortOrder", () => {
		expect(
			projectCreateSchema.safeParse({ ...valid, sortOrder: 1.5 }).success
		).toBe(false)
	})

	it("rejects NaN as a sortOrder", () => {
		expect(
			projectCreateSchema.safeParse({ ...valid, sortOrder: NaN }).success
		).toBe(false)
	})

	it("accepts a non-integer sortOrder on a link only if integer", () => {
		const result = projectCreateSchema.safeParse({
			...valid,
			links: [{ label: "L", url: "https://example.com", sortOrder: 2.5 }],
		})
		expect(result.success).toBe(false)
	})
})

// #endregion

// #region Description whitespace

describe("postCreateSchema — description whitespace", () => {
	const basePost = {
		title: "T",
		slug: "t",
		body: "B",
		datetime: "2024-01-01-0900",
	}

	function parsedDescription(
		description: string | null
	): string | null | undefined {
		const result = postCreateSchema.safeParse({ ...basePost, description })

		if (!result.success) {
			throw new Error(result.error.message)
		}

		return result.data.description
	}

	it("puts a pasted multi-line description on one line", () => {
		expect(parsedDescription("First line.\nSecond line.\r\n\tThird.")).toBe(
			"First line. Second line. Third."
		)
	})

	it("collapses runs of spaces and trims both ends", () => {
		expect(parsedDescription("  Two   spaces  inside.  ")).toBe(
			"Two spaces inside."
		)
	})

	it("turns a whitespace-only description into an empty one, which the routes derive from", () => {
		expect(parsedDescription(" \n\t ")).toBe("")
	})

	it("measures the 160-char cap after collapsing", () => {
		const collapsesTo160 = `${"x".repeat(80)}\n\n   ${"x".repeat(79)}`

		expect(parsedDescription(collapsesTo160)).toHaveLength(160)
	})

	it.each([
		["a word-boundary cut", "word ".repeat(100)],
		["a hard slice", "a".repeat(400)],
	])("accepts what the derivation produces for %s", (_label, body) => {
		// The schema cap and `deriveDescription` share `DESCRIPTION_MAX_CHARS`; a
		// derived value the schema rejected made the edit form unable to save.
		expect(parsedDescription(deriveDescription(body))).toHaveLength(
			DESCRIPTION_MAX_CHARS
		)
	})

	it("still rejects a description that is over 160 chars once collapsed", () => {
		const result = postCreateSchema.safeParse({
			...basePost,
			description: `${"x".repeat(80)}\n${"x".repeat(80)}`,
		})

		expect(result.success).toBe(false)
	})

	it("keeps null, which the routes also derive from", () => {
		expect(parsedDescription(null)).toBeNull()
	})
})

describe("title whitespace", () => {
	function parsedPostTitle(title: string): string {
		const result = postCreateSchema.safeParse({
			title,
			slug: "t",
			body: "B",
			datetime: "2024-01-01-0900",
		})

		if (!result.success) {
			throw new Error(result.error.message)
		}

		return result.data.title
	}

	it("puts a post title with a newline on one line", () => {
		// `buildPostMarkdownFile` writes the title into a frontmatter line, and
		// `parseFrontmatter` reads line by line, so a newline breaks the block.
		expect(parsedPostTitle("A title\nwith a break")).toBe(
			"A title with a break"
		)
	})

	it("trims and collapses a padded post title", () => {
		expect(parsedPostTitle("  Spaced   out  ")).toBe("Spaced out")
	})

	it("measures the 200-char post title cap after collapsing", () => {
		// Exactly the cap once collapsed, 204 raw, so the cap must not see the raw
		// string.
		const collapsesToFit = `${"x".repeat(100)}\n\n   ${"x".repeat(99)}`

		expect(parsedPostTitle(collapsesToFit)).toHaveLength(200)
	})

	it("collapses a guide title too", () => {
		const result = guideCreateSchema.safeParse({
			slug: "a-guide",
			title: "A guide\ntitle",
			description: "A guide description.",
			body: "Body markdown.",
		})

		expect(result.success && result.data.title).toBe("A guide title")
	})

	it("still rejects a whitespace-only post title", () => {
		const result = postCreateSchema.safeParse({
			title: " \n\t ",
			slug: "t",
			body: "B",
			datetime: "2024-01-01-0900",
		})

		expect(result.success).toBe(false)
	})
})

describe("a title that slugs to nothing", () => {
	const base = { body: "B", datetime: "2024-01-01-0900" }
	// `createSlug` keeps only `[a-z0-9-]`, so this empties. No schema derives
	// a slug from the title, so none of them may reject it.
	const title = "日本語のタイトル"

	it("is accepted by postCreateSchema, where the slug is authored", () => {
		const result = postCreateSchema.safeParse({
			...base,
			title,
			slug: "a-japanese-post",
		})

		expect(result.success && result.data.title).toBe(title)
	})

	it("is accepted by postFileSchema, where `slug:` decides", () => {
		const result = postFileSchema.safeParse({ ...base, title })

		expect(result.success && result.data.title).toBe(title)
	})

	it("is accepted by postUpdateSchema, which never touches the slug", () => {
		// The edit form sends the title on every save, so a post with this title
		// would otherwise fail its first edit.
		const result = postUpdateSchema.safeParse({ title })

		expect(result.success && result.data.title).toBe(title)
	})

	it("still rejects an empty title on update", () => {
		expect(postUpdateSchema.safeParse({ title: "  " }).success).toBe(false)
	})

	it("still enforces every other rule on the file path", () => {
		expect(
			postFileSchema.safeParse({ ...base, title: "t".repeat(201) }).success
		).toBe(false)
		expect(postFileSchema.safeParse({ ...base, title: "  " }).success).toBe(
			false
		)
	})
})

describe("update schemas inherit the collapse", () => {
	// The transform reaches `.partial()` through a `ZodPipe` wrapped in
	// `.nullable().optional()`. The admin edit form is the likeliest source of a
	// pasted line break and it goes through these, not the create schemas.
	it("collapses a post description on a partial update", () => {
		const result = postUpdateSchema.safeParse({
			description: "First line.\nSecond line.",
		})

		expect(result.success && result.data.description).toBe(
			"First line. Second line."
		)
	})

	it("collapses a post title on a partial update", () => {
		const result = postUpdateSchema.safeParse({ title: "A title\nbroken" })

		expect(result.success && result.data.title).toBe("A title broken")
	})

	it("collapses a guide description on a partial update", () => {
		const result = guideUpdateSchema.safeParse({
			description: "First line.\nSecond line.",
		})

		expect(result.success && result.data.description).toBe(
			"First line. Second line."
		)
	})

	it("collapses a guide title on a partial update", () => {
		const result = guideUpdateSchema.safeParse({ title: "A guide\ntitle" })

		expect(result.success && result.data.title).toBe("A guide title")
	})
})

describe("guideCreateSchema — description whitespace", () => {
	const baseGuide = {
		slug: "a-guide",
		title: "A guide",
		body: "Body markdown.",
	}

	it("puts a pasted multi-line description on one line", () => {
		const result = guideCreateSchema.safeParse({
			...baseGuide,
			description: "First line.\n\nSecond line.",
		})

		expect(result.success && result.data.description).toBe(
			"First line. Second line."
		)
	})

	it("rejects a whitespace-only description, since a guide's is required", () => {
		const result = guideCreateSchema.safeParse({
			...baseGuide,
			description: " \n ",
		})

		expect(result.success).toBe(false)
	})

	it("measures the 160-char cap after collapsing", () => {
		const result = guideCreateSchema.safeParse({
			...baseGuide,
			description: `${"x".repeat(80)}\n\n${"x".repeat(79)}`,
		})

		expect(result.success && result.data.description).toHaveLength(160)
	})
})

// #endregion

// #region String length boundaries

describe("postCreateSchema — title/body/description max-length boundaries", () => {
	const basePost = {
		title: "T",
		slug: "t",
		body: "B",
		datetime: "2024-01-01-0900",
	}

	it("rejects a title longer than 200 characters", () => {
		const result = postCreateSchema.safeParse({
			...basePost,
			title: "x".repeat(201),
		})
		expect(result.success).toBe(false)
	})

	it("rejects a body longer than 100_000 characters", () => {
		const result = postCreateSchema.safeParse({
			...basePost,
			body: "x".repeat(100_001),
		})
		expect(result.success).toBe(false)
	})

	it("rejects a description longer than 160 characters", () => {
		const result = postCreateSchema.safeParse({
			...basePost,
			description: "x".repeat(161),
		})
		expect(result.success).toBe(false)
	})

	it("accepts title/body/description at exactly the configured max", () => {
		const result = postCreateSchema.safeParse({
			...basePost,
			title: "x".repeat(200),
			body: "x".repeat(100_000),
			description: "x".repeat(160),
		})
		expect(result.success).toBe(true)
	})
})

describe("projectCreateSchema — name/summary max-length boundaries", () => {
	const baseProject = {
		name: "N",
		slug: "n",
		summary: "S",
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
	}

	it("rejects a name longer than 80 characters", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			name: "x".repeat(81),
		})
		expect(result.success).toBe(false)
	})

	it("rejects a summary longer than 300 characters", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			summary: "x".repeat(301),
		})
		expect(result.success).toBe(false)
	})

	it("accepts name/summary at exactly the configured max", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			name: "x".repeat(80),
			summary: "x".repeat(300),
		})
		expect(result.success).toBe(true)
	})
})

describe("projectCreateSchema — role/accentColor/nested field bounds", () => {
	const baseProject = {
		name: "N",
		slug: "n",
		summary: "S",
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
	}

	it("rejects a role longer than 80 characters", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			role: "x".repeat(81),
		})
		expect(result.success).toBe(false)
	})

	it("accepts a role at exactly 80 characters", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			role: "x".repeat(80),
		})
		expect(result.success).toBe(true)
	})

	it("rejects a link label longer than 60 characters", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			links: [{ label: "x".repeat(61), url: "https://example.com" }],
		})
		expect(result.success).toBe(false)
	})

	it("rejects a section image caption longer than 300 characters", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			sections: [
				{
					title: "S",
					description: "D",
					kind: "text",
					layout: "stacked",
					images: [
						{ url: "https://example.com/i.png", caption: "x".repeat(301) },
					],
				},
			],
		})
		expect(result.success).toBe(false)
	})

	it("rejects a section title longer than 200 characters", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			sections: [
				{
					title: "x".repeat(201),
					description: "D",
					kind: "text",
					layout: "stacked",
				},
			],
		})
		expect(result.success).toBe(false)
	})
})

describe("projectCreateSchema — accentColor hex validation", () => {
	const baseProject = {
		name: "N",
		slug: "n",
		summary: "S",
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
	}

	it.each([
		["a 3-digit hex color", "#abc"],
		["a 6-digit hex color", "#6366f1"],
		["an 8-digit hex color with alpha", "#6366f1ff"],
	])("accepts %s", (_label, accentColor) => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			accentColor,
		})
		expect(result.success).toBe(true)
	})

	it.each([
		// A named color renders without the `#` prefix the project page expects
		// and produces a broken CSS custom property.
		["a named CSS color", "red"],
		["a hex missing the leading '#'", "6366f1"],
		["a 5-digit hex (not a valid CSS form)", "#12345"],
		["a hex with non-hex characters", "#gggggg"],
	])("rejects %s", (_label, accentColor) => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			accentColor,
		})
		expect(result.success).toBe(false)
	})

	it("accepts null to clear the accent color", () => {
		const result = projectCreateSchema.safeParse({
			...baseProject,
			accentColor: null,
		})
		expect(result.success).toBe(true)
	})
})

// #endregion

// #region Product-page fields

describe("projectCreateSchema — product-page fields", () => {
	const base = {
		name: "Digest",
		slug: "digest",
		summary: "A food and symptom journal.",
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
	}
	const theme = GREEN_BAND_THEME
	const plans = [
		{ name: "Free, forever", features: ["Meals."], sortOrder: 1 },
		{
			name: "Insights",
			isHighlighted: true,
			features: ["Suspects."],
			sortOrder: 2,
		},
	]
	const offers = [
		{ name: "Free", plan: "Free, forever", price: "0", priceCurrency: "USD" },
		{
			name: "Insights, monthly",
			plan: "Insights",
			price: "6.99",
			priceCurrency: "USD",
			billingPeriod: "P1M",
		},
	]

	function issueMessages(input: unknown): string[] {
		const result = projectCreateSchema.safeParse(input)

		return result.success ? [] : result.error.issues.map((i) => i.message)
	}

	it("accepts a full product page: text fields, plans, offers with plans and notes, palette, every section kind", () => {
		const result = projectCreateSchema.safeParse({
			...base,
			pageLayout: "product",
			isOwnApp: true,
			metaDescription: "Digest is a food and symptom journal for iPhone.",
			heroEyebrow: "Food and symptom journal for iPhone and iPad",
			heroHeadline: "Find which foods to suspect",
			heroImageAlt: "Four cards from Digest.",
			storeNote: "Logging is free, forever.",
			closingHeadline: "10 seconds a meal",
			closingBody: "Three weeks of this is the cheap way to find out.",
			disclaimer: "Digest is not a medical device.",
			plans,
			offers: [offers[0], { ...offers[1], note: "14-day free trial" }],
			palette: { light: theme, dark: theme },
			sections: [
				{
					title: "Guessing cuts too much",
					description: "A guess takes out more than it needs to.",
					kind: "text",
					layout: "stacked",
					images: [
						{
							url: "https://example.com/a.png",
							caption: null,
							alt: "A long description.",
						},
					],
				},
				{
					title: "How it works",
					kind: "steps",
					items: [
						{
							title: "Log a meal in 10 seconds",
							description: "Type it.",
							images: [{ url: "https://example.com/log.png", alt: "Log." }],
						},
						{ title: "Then how you feel", description: "Log it." },
					],
				},
				{
					title: "Test a suspect",
					description: "Stop eating it for a while.",
					kind: "text",
					layout: "split",
				},
				{
					title: "Free and paid",
					description: "Prices are for the US.",
					kind: "pricing",
				},
			],
		})

		expect(result.success).toBe(true)
	})

	it("collapses whitespace in the meta description and caps it at the description limit", () => {
		const collapsed = projectCreateSchema.safeParse({
			...base,
			metaDescription: "Two\nlines.",
		})
		expect(collapsed.success && collapsed.data.metaDescription).toBe(
			"Two lines."
		)

		expect(
			projectCreateSchema.safeParse({
				...base,
				metaDescription: "x".repeat(DESCRIPTION_MAX_CHARS + 1),
			}).success
		).toBe(false)
	})

	it("rejects an empty hero line rather than storing an empty heading part", () => {
		expect(
			projectCreateSchema.safeParse({ ...base, heroEyebrow: "   " }).success
		).toBe(false)
	})

	it("rejects text fields past their limits", () => {
		expect(
			projectCreateSchema.safeParse({ ...base, heroHeadline: "x".repeat(81) })
				.success
		).toBe(false)
		expect(
			projectCreateSchema.safeParse({ ...base, storeNote: "x".repeat(141) })
				.success
		).toBe(false)
		expect(
			projectCreateSchema.safeParse({ ...base, closingBody: "x".repeat(201) })
				.success
		).toBe(false)
	})

	it("rejects two plans with the same name, since offers point at plans by name", () => {
		expect(
			issueMessages({
				...base,
				plans: [plans[0], { ...plans[1], name: "Free, forever" }],
			})
		).toContain("Duplicate plan names: Free, forever")
	})

	it("rejects more than one highlighted plan", () => {
		expect(
			issueMessages({
				...base,
				plans: [{ ...plans[0], isHighlighted: true }, plans[1]],
			})
		).toContain("At most one plan can be highlighted")
	})

	it("rejects a plan with no features", () => {
		expect(
			projectCreateSchema.safeParse({
				...base,
				plans: [{ name: "Free", features: [] }],
			}).success
		).toBe(false)
	})

	it("rejects an offer that names no plan when the project has plans", () => {
		expect(
			issueMessages({
				...base,
				plans,
				offers: [{ name: "Free", price: "0", priceCurrency: "USD" }],
			})
		).toContain("Every offer needs a plan when the project has plans")
	})

	it("rejects an offer that names a plan that doesn't exist", () => {
		expect(
			issueMessages({
				...base,
				plans,
				offers: [{ ...offers[0], plan: "Pro" }],
			})
		).toContain('No plan is named "Pro"')
	})

	it("rejects an offer naming a plan when a create sends no plans at all", () => {
		expect(issueMessages({ ...base, offers })).toEqual(
			expect.arrayContaining(['No plan is named "Free, forever"'])
		)
	})

	const oneTime = [{ name: "One-time", price: "3.99", priceCurrency: "USD" }]
	const plansMessage =
		"A product page with offers needs plans: it prints prices inside plan cards"

	it("rejects a product page with offers and no plans, since its prices print only inside plan cards", () => {
		expect(
			issueMessages({ ...base, pageLayout: "product", offers: oneTime })
		).toContain(plansMessage)
		expect(
			issueMessages({
				...base,
				pageLayout: "product",
				offers: oneTime,
				plans: [],
			})
		).toContain(plansMessage)
	})

	it("asks for plans by page layout alone, whoever owns the project", () => {
		expect(
			issueMessages({
				...base,
				pageLayout: "product",
				isOwnApp: false,
				offers: oneTime,
			})
		).toContain(plansMessage)
		expect(
			issueMessages({
				...base,
				pageLayout: "portfolio",
				isOwnApp: true,
				offers: oneTime,
			})
		).not.toContain(plansMessage)
	})

	it("accepts offers without plans on the portfolio page", () => {
		// The tabbed layout prints offers on their own; only the product page
		// needs plans.
		expect(
			projectCreateSchema.safeParse({ ...base, offers: oneTime }).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({
				...base,
				pageLayout: "portfolio",
				offers: oneTime,
			}).success
		).toBe(true)
	})

	it("accepts a product page with no offers and no plans", () => {
		expect(
			projectCreateSchema.safeParse({ ...base, pageLayout: "product" }).success
		).toBe(true)
	})

	it.each([
		["heroEyebrow", 80],
		["heroHeadline", 80],
		["heroImageAlt", 300],
		["storeNote", 140],
		["closingHeadline", 80],
		["closingBody", 200],
		["disclaimer", 300],
	])("caps %s at %i characters", (field, limit) => {
		expect(
			projectCreateSchema.safeParse({ ...base, [field]: "x".repeat(limit) })
				.success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({ ...base, [field]: "x".repeat(limit + 1) })
				.success
		).toBe(false)
	})

	it("caps the plans at 4, each with 1 to 12 features of at most 160 characters", () => {
		const plan = (name: string, features: string[]) => ({ name, features })
		const fourPlans = ["A", "B", "C", "D"].map((name) => plan(name, ["x"]))

		expect(
			projectCreateSchema.safeParse({ ...base, plans: fourPlans }).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({
				...base,
				plans: [...fourPlans, plan("E", ["x"])],
			}).success
		).toBe(false)
		expect(
			projectCreateSchema.safeParse({
				...base,
				plans: [plan("A", Array<string>(12).fill("x"))],
			}).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({
				...base,
				plans: [plan("A", Array<string>(13).fill("x"))],
			}).success
		).toBe(false)
		expect(
			projectCreateSchema.safeParse({ ...base, plans: [plan("A", [])] }).success
		).toBe(false)
		expect(
			projectCreateSchema.safeParse({
				...base,
				plans: [plan("A", ["x".repeat(160)])],
			}).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse({
				...base,
				plans: [plan("A", ["x".repeat(161)])],
			}).success
		).toBe(false)
	})

	it("caps a plan's name, and the plan an offer names, at 60 characters", () => {
		const name = "x".repeat(60)
		const withPlan = (planName: string, offerPlan: string) => ({
			...base,
			plans: [{ name: planName, features: ["x"] }],
			offers: [
				{ name: "Pro", plan: offerPlan, price: "9", priceCurrency: "USD" },
			],
		})

		expect(projectCreateSchema.safeParse(withPlan(name, name)).success).toBe(
			true
		)
		expect(
			issueMessages(withPlan(`${name}x`, `${name}x`)).length
		).toBeGreaterThan(0)
		expect(
			projectCreateSchema
				.safeParse(withPlan(name, `${name}x`))
				.error?.issues.some((issue) => issue.path.join(".") === "offers.0.plan")
		).toBe(true)
	})

	it("caps a section image's alt text and caption at 300 characters", () => {
		const withImage = (image: object) => ({
			...base,
			sections: [
				{
					title: "A",
					description: "a",
					kind: "text",
					layout: "stacked",
					images: [{ url: "https://example.com/a.png", ...image }],
				},
			],
		})

		expect(
			projectCreateSchema.safeParse(withImage({ alt: "x".repeat(300) })).success
		).toBe(true)
		expect(
			projectCreateSchema.safeParse(withImage({ alt: "x".repeat(301) })).success
		).toBe(false)
		expect(
			projectCreateSchema.safeParse(withImage({ caption: "x".repeat(301) }))
				.success
		).toBe(false)
	})

	it("accepts null plans, offers and palette on a create, as none", () => {
		expect(
			projectCreateSchema.safeParse({
				...base,
				plans: null,
				offers: null,
				palette: null,
			}).success
		).toBe(true)
	})

	it("rejects two pricing sections", () => {
		expect(
			issueMessages({
				...base,
				plans,
				offers,
				sections: [
					{ title: "A", kind: "pricing" },
					{ title: "B", kind: "pricing" },
				],
			})
		).toContain("At most one section can be a pricing section")
	})

	it("rejects a pricing section on a project without offers, a heading over nothing", () => {
		expect(
			issueMessages({
				...base,
				sections: [{ title: "Pricing", kind: "pricing" }],
			})
		).toContain("A pricing section needs the project to have offers")
	})

	it("accepts an offer note and rejects an empty or long one", () => {
		const withNote = (note: string) => ({
			...base,
			plans,
			offers: [offers[0], { ...offers[1], note }],
		})

		expect(
			projectCreateSchema.safeParse(withNote("14-day free trial")).success
		).toBe(true)
		expect(projectCreateSchema.safeParse(withNote("  ")).success).toBe(false)
		expect(
			projectCreateSchema.safeParse(withNote("x".repeat(81))).success
		).toBe(false)
	})

	// #region Highlighted price

	const proPlans = [
		plans[0],
		{ name: "Pro", features: ["Everything."], sortOrder: 2 },
	]
	const proOffers = [
		offers[0],
		{
			name: "Pro, monthly",
			plan: "Pro",
			price: "12.00",
			priceCurrency: "USD",
			billingPeriod: "P1M",
		},
		{
			name: "Pro, yearly",
			plan: "Pro",
			price: "108.00",
			priceCurrency: "USD",
			billingPeriod: "P1Y",
		},
		{
			name: "Pro, lifetime",
			plan: "Pro",
			price: "249.00",
			priceCurrency: "USD",
		},
	]
	const noSavingMessage =
		"A highlighted price needs a saving to show: a monthly or yearly price, cheaper per month than a shorter paid one in its plan and currency"

	function withHighlighted(flagged: readonly number[], offerList = proOffers) {
		return {
			...base,
			plans: proPlans,
			offers: offerList.map((offer, index) =>
				flagged.includes(index) ? { ...offer, isHighlighted: true } : offer
			),
		}
	}

	it("accepts a highlighted yearly price that saves against the monthly one in its plan", () => {
		expect(projectCreateSchema.safeParse(withHighlighted([2])).success).toBe(
			true
		)
	})

	it("keeps the flag through the parse, so the import stores it", () => {
		const result = projectCreateSchema.safeParse(withHighlighted([2]))

		expect(result.success && result.data.offers?.[2].isHighlighted).toBe(true)
	})

	// The page's only words for the highlight are its "Save X%" line; a
	// one-time price has no per-month cost to compare, so it would be boxed
	// with nothing to say why.
	it("rejects a highlighted one-time price, even beside cheaper subscriptions", () => {
		expect(issueMessages(withHighlighted([3]))).toContain(noSavingMessage)
	})

	it("rejects a highlighted monthly price, which nothing shorter undercuts", () => {
		expect(issueMessages(withHighlighted([1]))).toContain(noSavingMessage)
	})

	it("rejects a highlighted price that saves nothing per month", () => {
		const atMonthlyRate = { ...proOffers[2], price: "144.00" }

		expect(
			issueMessages(
				withHighlighted([2], [proOffers[0], proOffers[1], atMonthlyRate])
			)
		).toContain(noSavingMessage)
	})

	it("rejects a highlighted price whose only cheaper rival is in another plan, a free one, or another currency", () => {
		const yearly = proOffers[2]
		const elsewhere = { ...proOffers[1], plan: plans[0].name }
		const freeMonthly = { ...proOffers[1], price: "0" }
		const euroMonthly = { ...proOffers[1], priceCurrency: "EUR" }

		for (const rival of [elsewhere, freeMonthly, euroMonthly]) {
			expect(
				issueMessages(withHighlighted([2], [proOffers[0], rival, yearly]))
			).toContain(noSavingMessage)
		}
	})

	it("rejects two highlighted prices", () => {
		expect(issueMessages(withHighlighted([1, 2]))).toContain(
			"At most one offer can be highlighted"
		)
	})

	it("rejects a free price as the highlight, which would otherwise read as a 100% saving", () => {
		const freeYearly = { ...proOffers[2], price: "0" }

		expect(
			issueMessages(
				withHighlighted([2], [proOffers[0], proOffers[1], freeYearly])
			)
		).toContain("A free price can't be highlighted")
	})

	it("compares across all offers when none names a plan", () => {
		const unplanned = [
			{
				name: "Monthly",
				price: "2.99",
				priceCurrency: "USD",
				billingPeriod: "P1M",
			},
			{
				name: "Yearly",
				price: "19.99",
				priceCurrency: "USD",
				billingPeriod: "P1Y",
			},
		]

		expect(
			projectCreateSchema.safeParse({
				...base,
				offers: [unplanned[0], { ...unplanned[1], isHighlighted: true }],
			}).success
		).toBe(true)
		expect(
			issueMessages({
				...base,
				offers: [{ ...unplanned[1], isHighlighted: true }],
			})
		).toContain(noSavingMessage)
	})

	// The rule groups by `offer.plan`, and the page groups by plan card, or all
	// offers when there are no plans. The two agree only while a planless offer
	// beside plans is refused, so a planless monthly can't stand in as the
	// highlighted yearly's rival in a card it never prints in.
	it("refuses a planless rival beside plans, so the rule's group is always the card's", () => {
		const { plan: _plan, ...planlessMonthly } = proOffers[1]

		expect(
			issueMessages({
				...base,
				plans: proPlans,
				offers: [
					proOffers[0],
					planlessMonthly,
					{ ...proOffers[2], isHighlighted: true },
				],
			})
		).toContain("Every offer needs a plan when the project has plans")
	})

	// #endregion

	it("rejects a palette value that isn't a hex colour, which would otherwise reach the page's CSS", () => {
		expect(
			projectCreateSchema.safeParse({
				...base,
				palette: {
					light: { ...theme, band: "red;} body{display:none" },
					dark: theme,
				},
			}).success
		).toBe(false)
	})

	it("rejects a palette with only one theme", () => {
		expect(
			projectCreateSchema.safeParse({ ...base, palette: { light: theme } })
				.success
		).toBe(false)
	})
})

describe("projectCreateSchema — section kinds", () => {
	const base = {
		name: "Digest",
		slug: "digest",
		summary: "A food and symptom journal.",
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
	}
	const steps = [
		{ title: "Log a meal", description: "Type it." },
		{ title: "Then how you feel", description: "Log it." },
	]

	function parseSections(sections: unknown[]) {
		return projectCreateSchema.safeParse({ ...base, sections })
	}

	function sectionMessages(sections: unknown[]): string[] {
		const result = parseSections(sections)

		return result.success ? [] : result.error.issues.map((i) => i.message)
	}

	it("rejects a section without a kind, so none is taken for granted", () => {
		expect(
			parseSections([{ title: "A", description: "a", layout: "stacked" }])
				.success
		).toBe(false)
	})

	it("rejects a text section without a layout, or with an unknown one", () => {
		expect(
			parseSections([{ title: "A", description: "a", kind: "text" }]).success
		).toBe(false)
		expect(
			parseSections([
				{ title: "A", description: "a", kind: "text", layout: "horizontal" },
			]).success
		).toBe(false)
	})

	it("rejects a text section with an empty body", () => {
		expect(
			parseSections([
				{ title: "A", description: "", kind: "text", layout: "stacked" },
			]).success
		).toBe(false)
	})

	it("rejects steps on a text section", () => {
		expect(
			sectionMessages([
				{
					title: "A",
					description: "a",
					kind: "text",
					layout: "split",
					items: steps,
				},
			])
		).toContain("A text section has no items")
	})

	it("needs 2 to 10 steps in a steps section", () => {
		expect(
			parseSections([{ title: "How", kind: "steps", items: steps.slice(0, 1) }])
				.success
		).toBe(false)
		expect(
			parseSections([{ title: "How", kind: "steps", items: steps }]).success
		).toBe(true)
		expect(
			parseSections([
				{
					title: "How",
					kind: "steps",
					items: Array.from({ length: 11 }, () => steps[0]),
				},
			]).success
		).toBe(false)
	})

	it("rejects a step without a title or a body", () => {
		expect(
			parseSections([
				{
					title: "How",
					kind: "steps",
					items: [{ title: " ", description: "Type it." }, steps[1]],
				},
			]).success
		).toBe(false)
		expect(
			parseSections([
				{
					title: "How",
					kind: "steps",
					items: [{ title: "Log a meal", description: "" }, steps[1]],
				},
			]).success
		).toBe(false)
	})

	it("rejects images on a steps section itself, pointing at its steps", () => {
		expect(
			sectionMessages([
				{
					title: "How",
					kind: "steps",
					items: steps,
					images: [{ url: "https://example.com/a.png" }],
				},
			])
		).toContain(
			"A steps section has no images of its own; put them on its steps"
		)
	})

	it("rejects images and items on a pricing section", () => {
		const pricing = {
			...base,
			pageLayout: "portfolio",
			offers: [{ name: "Once", price: "3.99", priceCurrency: "USD" }],
		}
		const messages = (section: object) => {
			const result = projectCreateSchema.safeParse({
				...pricing,
				sections: [{ title: "Pricing", kind: "pricing", ...section }],
			})

			return result.success ? [] : result.error.issues.map((i) => i.message)
		}

		expect(
			messages({ images: [{ url: "https://example.com/a.png" }] })
		).toContain("A pricing section has no images")
		expect(messages({ items: steps })).toContain(
			"A pricing section has no items"
		)
	})

	it("accepts the empty lists and the empty body the admin form sends", () => {
		// The form sends `images: []` and `items: []` for every section, and ""
		// for an empty intro.
		expect(
			parseSections([
				{
					title: "How",
					description: "",
					kind: "steps",
					images: [],
					items: steps,
				},
				{
					title: "A",
					description: "a",
					kind: "text",
					layout: "stacked",
					items: [],
				},
			]).success
		).toBe(true)
	})
})

describe("projectUpdateSchema — product-page fields", () => {
	it("refuses offers sent without plans, which it can't check against the stored ones", () => {
		const result = projectUpdateSchema.safeParse({
			pageLayout: "product",
			offers: [{ name: "Once", price: "3.99", priceCurrency: "USD" }],
		})

		expect(result.success).toBe(false)
		expect(result.error?.issues).toEqual([
			expect.objectContaining({
				path: ["plans"],
				message:
					"Send plans and offers together: each offer names its plan, so neither can be checked alone",
			}),
		])
	})

	it("refuses plans sent without offers, which could rename the plan a stored offer names", () => {
		const result = projectUpdateSchema.safeParse({
			plans: [{ name: "Pro", features: ["Everything."] }],
		})

		expect(result.success).toBe(false)
		expect(result.error?.issues.map((issue) => issue.path)).toEqual([
			["offers"],
		])
	})

	it("refuses null plans sent alone, since clearing them would orphan the stored offers", () => {
		expect(projectUpdateSchema.safeParse({ plans: null }).success).toBe(false)
	})

	it("accepts plans and offers cleared together", () => {
		expect(
			projectUpdateSchema.safeParse({ plans: null, offers: null }).success
		).toBe(true)
	})

	it("reads null plans sent with offers as none", () => {
		const result = projectUpdateSchema.safeParse({
			plans: null,
			offers: [{ name: "Pro", plan: "Pro", price: "9", priceCurrency: "USD" }],
		})

		expect(result.success).toBe(false)
		expect(result.error?.issues[0].message).toBe('No plan is named "Pro"')
	})

	it("requires plans of a product page whose offers it sends", () => {
		const result = projectUpdateSchema.safeParse({
			pageLayout: "product",
			plans: null,
			offers: [{ name: "Once", price: "3.99", priceCurrency: "USD" }],
		})

		expect(result.success).toBe(false)
		expect(result.error?.issues[0].message).toBe(
			"A product page with offers needs plans: it prints prices inside plan cards"
		)
	})

	it("refuses a pricing section sent with offers cleared", () => {
		const result = projectUpdateSchema.safeParse({
			sections: [{ title: "Pricing", kind: "pricing" }],
			plans: null,
			offers: null,
		})

		expect(result.success).toBe(false)
		expect(result.error?.issues[0].message).toBe(
			"A pricing section needs the project to have offers"
		)
	})

	it("accepts a null palette, which clears the band", () => {
		expect(projectUpdateSchema.safeParse({ palette: null }).success).toBe(true)
	})

	it("still rejects a product page's offers sent with an empty plans list", () => {
		expect(
			projectUpdateSchema.safeParse({
				pageLayout: "product",
				plans: [],
				offers: [{ name: "Once", price: "3.99", priceCurrency: "USD" }],
			}).success
		).toBe(false)
	})

	it("accepts a pricing section when a partial update leaves the offers out", () => {
		expect(
			projectUpdateSchema.safeParse({
				sections: [{ title: "Pricing", kind: "pricing" }],
			}).success
		).toBe(true)
	})

	it("accepts offers that name the plans sent with them", () => {
		expect(
			projectUpdateSchema.safeParse({
				plans: [{ name: "Free", features: ["Meals."] }],
				offers: [
					{ name: "Free", plan: "Free", price: "0", priceCurrency: "USD" },
				],
			}).success
		).toBe(true)
	})

	it("still checks offers against plans sent in the same payload", () => {
		const result = projectUpdateSchema.safeParse({
			plans: [{ name: "Free", features: ["Meals."] }],
			offers: [{ name: "Pro", plan: "Pro", price: "9", priceCurrency: "USD" }],
		})
		expect(result.success).toBe(false)
	})

	it("checks the highlighted price on an update that sends the offers", () => {
		const result = projectUpdateSchema.safeParse({
			plans: [{ name: "Pro", features: ["Everything."] }],
			offers: [
				{
					name: "Pro",
					plan: "Pro",
					price: "9",
					priceCurrency: "USD",
					billingPeriod: "P1Y",
					isHighlighted: true,
				},
			],
		})

		expect(result.success).toBe(false)
		expect(result.error?.issues[0].message).toBe(
			"A highlighted price needs a saving to show: a monthly or yearly price, cheaper per month than a shorter paid one in its plan and currency"
		)
	})
})

// #endregion

// #region loginSchema

describe("loginSchema", () => {
	it("accepts a valid email and password", () => {
		const result = loginSchema.safeParse({
			email: "admin@example.com",
			password: "secret-123",
		})
		expect(result.success).toBe(true)
	})

	it("rejects an invalid email", () => {
		const result = loginSchema.safeParse({
			email: "not-an-email",
			password: "secret-123",
		})
		expect(result.success).toBe(false)
	})

	it("rejects an empty password", () => {
		const result = loginSchema.safeParse({
			email: "admin@example.com",
			password: "",
		})
		expect(result.success).toBe(false)
	})

	it("rejects a missing email field", () => {
		const result = loginSchema.safeParse({ password: "secret-123" })
		expect(result.success).toBe(false)
	})

	it("rejects a missing password field", () => {
		const result = loginSchema.safeParse({ email: "admin@example.com" })
		expect(result.success).toBe(false)
	})

	it("trims and lowercases the email in the parsed output", () => {
		// So a mixed-case typo or an autofilled space still matches the configured
		// admin address inside `verifyCredentials`.
		const result = loginSchema.safeParse({
			email: " ADMIN@Example.COM ",
			password: "secret-123",
		})
		expect(result.success).toBe(true)
		expect(result.data?.email).toBe("admin@example.com")
	})
})

// #endregion
