import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getGuidesOverview } from "@/lib/db/guides"
import { makeGuideListItem, makeGuideTopicSummary } from "@/test/fixtures"
import GuidesPage, { metadata } from "./page"

vi.mock("@/lib/db/guides", () => ({ getGuidesOverview: vi.fn() }))

beforeEach(() => {
	vi.mocked(getGuidesOverview).mockReset()
})

describe("GuidesPage", () => {
	it("links each topic hub and each standalone guide", async () => {
		vi.mocked(getGuidesOverview).mockResolvedValue({
			topics: [
				{
					...makeGuideTopicSummary({
						slug: "better-decisions",
						title: "Better decisions",
					}),
					guides: [makeGuideListItem({ id: 2, slug: "grouped" })],
				},
			],
			ungrouped: [
				makeGuideListItem({ id: 3, slug: "standalone", title: "Standalone" }),
			],
		})

		render(await GuidesPage())

		expect(
			screen.getByRole("link", { name: /better decisions/i })
		).toHaveAttribute("href", "/guides/better-decisions")
		expect(screen.getByRole("link", { name: /standalone/i })).toHaveAttribute(
			"href",
			"/guides/standalone"
		)
	})

	it("says so when there is nothing to list", async () => {
		vi.mocked(getGuidesOverview).mockResolvedValue({
			topics: [],
			ungrouped: [],
		})

		render(await GuidesPage())

		expect(screen.getByText("Nothing here yet")).toBeInTheDocument()
		expect(screen.queryByRole("link")).not.toBeInTheDocument()
	})

	it("names its own address as canonical", () => {
		expect(metadata.alternates?.canonical).toBe("/guides")
	})
})
