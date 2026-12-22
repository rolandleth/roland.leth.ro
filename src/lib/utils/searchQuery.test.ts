import { describe, expect, it } from "vitest"
import { MAX_SEARCH_QUERY_LENGTH, normalizeSearchQuery } from "./searchQuery"

describe("normalizeSearchQuery", () => {
	it("trims a plain query", () => {
		expect(normalizeSearchQuery("  swift  ")).toBe("swift")
	})

	it("is empty when the parameter is absent", () => {
		expect(normalizeSearchQuery(undefined)).toBe("")
	})

	it("uses the first value of a repeated parameter", () => {
		expect(normalizeSearchQuery(["swift", "kotlin"])).toBe("swift")
	})

	it("is empty for an empty list", () => {
		expect(normalizeSearchQuery([])).toBe("")
	})

	it("replaces control characters, which Postgres refuses or never matches", () => {
		expect(normalizeSearchQuery("swift\u0000ui")).toBe("swift ui")
		expect(normalizeSearchQuery("\u0000")).toBe("")
	})

	it("cuts a long query at the limit", () => {
		const query = "a".repeat(MAX_SEARCH_QUERY_LENGTH + 20)

		expect(normalizeSearchQuery(query)).toHaveLength(MAX_SEARCH_QUERY_LENGTH)
	})

	it("doesn't cut an emoji in half", () => {
		const query = "a".repeat(MAX_SEARCH_QUERY_LENGTH - 1) + "🙂🙂"

		expect(normalizeSearchQuery(query).endsWith("🙂")).toBe(true)
	})

	it("leaves no space at the end after a cut", () => {
		const query = "a".repeat(MAX_SEARCH_QUERY_LENGTH - 1) + " b"

		expect(normalizeSearchQuery(query)).toBe(
			"a".repeat(MAX_SEARCH_QUERY_LENGTH - 1)
		)
	})
})
