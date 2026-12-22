import { render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { expectFailedSave, expectLockedWhileSaving } from "@/test/adminForms"
import {
	mockFetchError,
	mockFetchOk,
	mockRouter,
} from "@/test/mocks/adminRequests"
import { isUnloadGuarded } from "@/test/unsavedChanges"
import { setupUser } from "@/test/user"
import GuideTopicForm from "./GuideTopicForm"

const user = setupUser()

vi.mock("next/navigation", () => ({
	useRouter: vi.fn(),
}))

vi.mock("@/components/admin/MarkdownEditor", () => ({
	default: () => null,
}))

const initialData = {
	id: 3,
	slug: "decisions",
	title: "Decisions",
	shortDescription: "How to make them.",
	description: "A longer description.",
	projectSlug: null,
	published: true,
}

beforeEach(() => {
	vi.resetAllMocks()
	mockRouter()
})

// #region Delete

describe("GuideTopicForm — delete", () => {
	it("says on the page why a topic with guides can't be deleted", () => {
		render(
			<GuideTopicForm initialData={initialData} projects={[]} guideCount={2} />
		)
		const button = screen.getByRole("button", { name: "Delete" })

		expect(button).toBeDisabled()
		expect(button).toHaveAccessibleDescription(
			"Move or delete this topic's guides first."
		)
		expect(
			screen.getByText("Move or delete this topic's guides first.")
		).toBeVisible()
	})

	it("gives no reason when the topic can be deleted", () => {
		render(<GuideTopicForm initialData={initialData} projects={[]} />)

		expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled()
		expect(screen.queryByText(/move or delete/i)).not.toBeInTheDocument()
	})
})

// #endregion

// #region Unsaved changes

describe("GuideTopicForm — unsaved changes", () => {
	it("guards closing the tab only once something was typed", async () => {
		render(<GuideTopicForm projects={[]} />)

		expect(isUnloadGuarded()).toBe(false)

		await user.type(screen.getByLabelText(/^title/i), "Decisions")

		expect(isUnloadGuarded()).toBe(true)
	})

	it("starts with no unsaved changes in edit mode", () => {
		render(<GuideTopicForm initialData={initialData} projects={[]} />)

		expect(isUnloadGuarded()).toBe(false)
	})

	it("stops guarding once the save succeeds", async () => {
		mockFetchOk()
		render(<GuideTopicForm initialData={initialData} projects={[]} />)

		await user.type(screen.getByLabelText(/^title/i), " revisited")

		expect(isUnloadGuarded()).toBe(true)

		await user.click(screen.getByRole("button", { name: /save topic/i }))

		await waitFor(() => expect(isUnloadGuarded()).toBe(false))
	})

	// The assertions are in `expectFailedSave`, which the lint rule can't see into.
	// eslint-disable-next-line sonarjs/assertions-in-tests
	it("shows the API's error and stays on the form, still guarded, when the save fails", async () => {
		const { push } = mockRouter()
		mockFetchError(409, { error: "Slug already taken" })
		render(<GuideTopicForm initialData={initialData} projects={[]} />)

		await user.type(screen.getByLabelText(/^title/i), " revisited")
		await user.click(screen.getByRole("button", { name: /save topic/i }))

		await expectFailedSave({
			message: "Slug already taken (HTTP 409)",
			push,
			saveButton: /save topic/i,
		})
	})

	// The assertions are in `expectLockedWhileSaving`, which the lint rule can't
	// see into.
	// eslint-disable-next-line sonarjs/assertions-in-tests
	it("locks the form while a save runs, and unlocks it when the save fails", async () => {
		render(<GuideTopicForm initialData={initialData} projects={[]} />)

		await expectLockedWhileSaving({ user, saveButton: /save topic/i })
	})
})

// #endregion
