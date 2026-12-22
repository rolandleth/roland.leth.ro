import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { listGuidesForAdmin, listGuideTopicsForAdmin } from "@/lib/db/guides"
import { makeGuideListItem, makeGuideTopicSummary } from "@/test/fixtures"
import GuidesTab from "./GuidesTab"
import type {
	AdminGuideListItem,
	AdminGuideTopicListItem,
} from "@/lib/db/guides"

vi.mock("@/lib/db/guides", () => ({
	listGuidesForAdmin: vi.fn(),
	listGuideTopicsForAdmin: vi.fn(),
}))

// The toggle calls `useRouter`, which would crash this render; it has its own
// suite.
vi.mock("@/components/admin/BooleanFlagToggle", () => ({
	default: () => null,
}))

const FUTURE = new Date("2999-01-01T09:00:00Z")

beforeEach(() => {
	vi.resetAllMocks()
})

function guide(
	overrides: Partial<AdminGuideListItem> = {}
): AdminGuideListItem {
	return { ...makeGuideListItem(), published: true, topic: null, ...overrides }
}

function topic(
	overrides: Partial<AdminGuideTopicListItem> = {}
): AdminGuideTopicListItem {
	return {
		...makeGuideTopicSummary(),
		published: true,
		guideCount: 1,
		...overrides,
	}
}

async function renderTab({
	guides = [],
	topics = [],
	query = "",
}: {
	guides?: AdminGuideListItem[]
	topics?: AdminGuideTopicListItem[]
	query?: string
} = {}) {
	vi.mocked(listGuidesForAdmin).mockResolvedValue({
		guides,
		totalCount: guides.length,
		totalPages: 1,
	})
	vi.mocked(listGuideTopicsForAdmin).mockResolvedValue(topics)

	return render(await GuidesTab({ query, page: 1 }))
}

describe("GuidesTab", () => {
	it("links each topic and guide to its editor by name", async () => {
		await renderTab({
			topics: [topic({ id: 4, title: "Decisions" })],
			guides: [guide({ id: 9, title: "A journal" })],
		})

		expect(
			screen.getByRole("link", { name: "Edit Decisions" })
		).toHaveAttribute("href", "/admin/guide-topics/4/edit")
		expect(
			screen.getByRole("link", { name: "Edit A journal" })
		).toHaveAttribute("href", "/admin/guides/9/edit")
	})

	it("hides the topics while searching, since the search doesn't cover them", async () => {
		await renderTab({
			topics: [topic({ title: "Decisions" })],
			guides: [guide()],
			query: "journal",
		})

		expect(screen.queryByText("Decisions")).not.toBeInTheDocument()
		expect(screen.getByText("1 result")).toBeInTheDocument()
	})

	it("marks a published guide with a future date as scheduled", async () => {
		await renderTab({ guides: [guide({ publishedAt: FUTURE })] })

		expect(screen.getByText(/scheduled for/i)).toBeInTheDocument()
	})

	it("marks a draft as a draft, not as scheduled, whatever its date", async () => {
		await renderTab({
			guides: [guide({ published: false, publishedAt: FUTURE })],
		})

		expect(screen.getByText(/draft/i)).toBeInTheDocument()
		expect(screen.queryByText(/scheduled for/i)).not.toBeInTheDocument()
	})

	it.each([
		["", "No guides yet."],
		["zebra", 'No results for "zebra".'],
	])("says why the list is empty for the search %j", async (query, message) => {
		await renderTab({ query })

		expect(screen.getByText(message)).toBeInTheDocument()
	})
})
