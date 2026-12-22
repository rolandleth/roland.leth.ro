import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { searchPosts } from "@/lib/db/posts"
import SearchPage, { generateMetadata } from "./page"
import type { PostSearchResult } from "@/lib/db/posts"
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/utils/searchQuery"

vi.mock("next/navigation", () => ({
	notFound: vi.fn(() => {
		throw new Error("NEXT_NOT_FOUND")
	}),
	useRouter: vi.fn(() => ({ push: vi.fn() })),
}))

vi.mock("@/lib/db/posts", () => ({
	SEARCH_RESULT_LIMIT: 50,
	searchPosts: vi.fn(),
}))

const post: PostSearchResult = {
	title: "Swift concurrency",
	slug: "swift-concurrency",
	section: "tech",
	datetime: "2026-05-01-1000",
	readingTime: "3 min read",
}

function props(q?: string | string[], section = "tech") {
	return {
		params: Promise.resolve({ section }),
		searchParams: Promise.resolve({ q }),
	}
}

async function renderPage(q?: string | string[]) {
	render(await SearchPage(props(q)))
}

beforeEach(() => {
	vi.clearAllMocks()
	vi.mocked(searchPosts).mockResolvedValue({ posts: [post], hasMore: false })
})

// #region Query handling

describe("SearchPage: query", () => {
	it("searches the first value when the parameter is repeated", async () => {
		await renderPage(["swift", "kotlin"])

		expect(searchPosts).toHaveBeenCalledWith("tech", "swift")
	})

	it("doesn't search without a query", async () => {
		await renderPage()

		expect(searchPosts).not.toHaveBeenCalled()
		expect(screen.queryByText(/nothing found/i)).not.toBeInTheDocument()
	})

	it("asks for a longer query instead of saying nothing matches", async () => {
		await renderPage("a")

		expect(searchPosts).not.toHaveBeenCalled()
		expect(screen.queryByText(/nothing found/i)).not.toBeInTheDocument()
		expect(screen.getByText(/at least 2 characters/i)).toBeInTheDocument()
	})

	it("cuts a query past the limit before searching", async () => {
		await renderPage("a".repeat(MAX_SEARCH_QUERY_LENGTH + 1))

		expect(searchPosts).toHaveBeenCalledWith(
			"tech",
			"a".repeat(MAX_SEARCH_QUERY_LENGTH)
		)
	})

	it("404s an unknown section", async () => {
		await expect(SearchPage(props("swift", "nope"))).rejects.toThrow()
	})
})

// #endregion

// #region Results

describe("SearchPage: results", () => {
	it("links each result to its post", async () => {
		await renderPage("swift")

		expect(
			screen.getByRole("link", { name: /swift concurrency/i })
		).toHaveAttribute("href", "/blog/tech/swift-concurrency")
		expect(screen.queryByText(/newest matches/i)).not.toBeInTheDocument()
	})

	it("says so when there are more matches than it shows", async () => {
		vi.mocked(searchPosts).mockResolvedValue({ posts: [post], hasMore: true })
		await renderPage("swift")

		expect(screen.getByText(/50 newest matches/i)).toBeInTheDocument()
	})

	it("says nothing was found when the search ran and matched nothing", async () => {
		vi.mocked(searchPosts).mockResolvedValue({ posts: [], hasMore: false })
		await renderPage("python")

		expect(screen.getByText(/nothing found/i)).toBeInTheDocument()
	})

	it("has a page heading", async () => {
		await renderPage()

		expect(
			screen.getByRole("heading", { level: 1, name: "Search Tech" })
		).toBeInTheDocument()
	})
})

// #endregion

// #region Metadata

describe("SearchPage: metadata", () => {
	it("keeps result pages out of search engines but lets them follow links", async () => {
		const metadata = await generateMetadata(props("swift"))

		expect(metadata.robots).toEqual({ index: false })
	})

	it("points every query at one canonical URL", async () => {
		const metadata = await generateMetadata(props("swift"))

		expect(metadata.alternates?.canonical).toBe("/blog/tech/search")
	})

	it("returns empty metadata for an unknown section", async () => {
		expect(await generateMetadata(props("swift", "nope"))).toEqual({})
	})
})

// #endregion
