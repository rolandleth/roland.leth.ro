import { render, screen, waitFor } from "@testing-library/react"
import { useEffect } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DISCONTINUED_PLACEMENT_HINT } from "@/components/admin/projectPlacement"
import {
	PlatformBucket,
	PlatformTag,
	ProjectPageLayout,
	ProjectProminence,
	ProjectStatus,
} from "@/generated/prisma/enums"
import { expectFailedSave, expectLockedWhileSaving } from "@/test/adminForms"
import {
	mockFetchError,
	mockFetchOk,
	mockRouter,
} from "@/test/mocks/adminRequests"
import { isUnloadGuarded } from "@/test/unsavedChanges"
import { setupUser } from "@/test/user"
import ProjectForm from "./ProjectForm"

vi.mock("next/navigation", () => ({
	useRouter: vi.fn(),
}))

// Stub sub-components that are not the focus of these tests. The upload stub
// exposes buttons that drive `onUploadingChange`, so the Save gate is testable
// without a real upload.
vi.mock("@/components/admin/ImageUpload", () => ({
	default: ({
		label,
		onUploadingChange,
	}: {
		label?: string
		onUploadingChange?: (isUploading: boolean) => void
	}) => (
		<div>
			<button type="button" onClick={() => onUploadingChange?.(true)}>
				Start upload: {label}
			</button>
			<button type="button" onClick={() => onUploadingChange?.(false)}>
				Finish upload: {label}
			</button>
		</div>
	),
}))
vi.mock("@/components/admin/SectionManager", () => ({
	default: () => null,
}))
vi.mock("@/components/admin/LinkManager", () => ({
	default: () => null,
}))
// Stub the picker: in create mode there's no bucket selected, but the form's
// submit-handler gate would block submit. Auto-fill a valid `{ bucket, tags }`
// on mount so the form's invariant is satisfied without per-test interaction.
// Picker behavior is covered by its own dedicated tests. Tests that exercise
// the empty-picker paths flip `mockPickerConfig.autoFill` before rendering:
// `"both"` (default) fills bucket + tags; `"bucket-only"` fills only the
// bucket so the no-tags branch is reachable; `"off"` leaves the picker empty
// so the no-bucket branch is reachable. Holder object so per-test mutation
// doesn't trip `prefer-const`.
const mockPickerConfig: { autoFill: "both" | "bucket-only" | "off" } = {
	autoFill: "both",
}
function MockPlatformPicker({
	bucket,
	onChange,
}: {
	bucket: PlatformBucket | null
	tags: PlatformTag[]
	onChange: (v: { bucket: PlatformBucket | null; tags: PlatformTag[] }) => void
}) {
	useEffect(() => {
		if (bucket != null) {
			return
		}

		if (mockPickerConfig.autoFill === "both") {
			onChange({ bucket: PlatformBucket.iOS, tags: [PlatformTag.iOS] })
		} else if (mockPickerConfig.autoFill === "bucket-only") {
			onChange({ bucket: PlatformBucket.iOS, tags: [] })
		}
		// `onChange` identity changes every render in the real form, so
		// depending on it would re-fire forever. Only fire once on mount.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [bucket])

	return <div aria-label="Platform" />
}
vi.mock("@/components/admin/PlatformPicker", () => ({
	default: MockPlatformPicker,
}))
vi.mock("@/components/ui/PresetOrFreeformInput", () => ({
	default: ({
		id,
		value,
		onChange,
		presets,
		presetLabel,
	}: {
		id?: string
		value: string
		onChange: (v: string) => void
		presets: readonly string[]
		presetLabel?: string
	}) => (
		// `required` is intentionally not forwarded — the form's HTML validation
		// would block submit in edit mode (initialData.role="Developer" isn't in
		// presets, so the select value falls back to ""). The dedicated
		// PresetOrFreeformInput test file covers required-behavior.
		<select
			id={id}
			value={presets.includes(value) ? value : ""}
			onChange={(e) => onChange(e.target.value)}
		>
			<option value="">{presetLabel ?? "Select…"}</option>
			{presets.map((p) => (
				<option key={p} value={p}>
					{p}
				</option>
			))}
		</select>
	),
}))

const initialData = {
	id: 3,
	name: "Existing App",
	slug: "existing-app",
	summary: "An existing app.",
	bucket: PlatformBucket.Mac,
	platformTags: [PlatformTag.macOS],
	role: "Developer",
	accentColor: "#6366f1",
	icon: null,
	cardImage: null,
	ogImage: null,
	heroImage: null,
	prominence: ProjectProminence.medium,
	pageLayout: ProjectPageLayout.portfolio,
	status: ProjectStatus.live,
	isOwnApp: false,
	date: "2023",
	sortOrder: 1,
	sections: [],
	links: [],
	faqs: [],
}

const user = setupUser()

/** Fills the fields create mode requires; the picker mock fills the platform. */
async function fillRequiredFields() {
	await user.type(screen.getByLabelText(/^name$/i), "New App")
	await user.selectOptions(screen.getByLabelText(/^role$/i), "Sole developer")
	await user.type(screen.getByLabelText(/^summary$/i), "A new app.")
}

async function clickSave() {
	await user.click(screen.getByRole("button", { name: /save project/i }))
}

beforeEach(() => {
	vi.resetAllMocks()
	mockPickerConfig.autoFill = "both"
})

// #region Create mode (no initialData)

describe("ProjectForm — create mode", () => {
	it("renders the name input", () => {
		mockRouter()
		render(<ProjectForm />)
		expect(screen.getByLabelText(/^name$/i)).toBeInTheDocument()
	})

	it("renders the platform picker", () => {
		mockRouter()
		render(<ProjectForm />)
		expect(screen.getByLabelText(/platform/i)).toBeInTheDocument()
	})

	it("renders the summary textarea", () => {
		mockRouter()
		render(<ProjectForm />)
		expect(screen.getByLabelText(/^summary$/i)).toBeInTheDocument()
	})

	// Discontinued became a status, so the own-app flag is the one checkbox
	// left; a second would be the old flag back beside the select.
	it("renders the own-app checkbox and the status select", () => {
		mockRouter()
		render(<ProjectForm />)
		const checkboxes = screen.getAllByRole("checkbox")
		expect(checkboxes).toHaveLength(1)
		expect(checkboxes[0]).toHaveAccessibleName("Own app")
		expect(screen.getByLabelText("Status")).toBeInTheDocument()
	})

	it("starts a new project at low prominence on the portfolio page", () => {
		mockRouter()
		render(<ProjectForm />)

		expect(screen.getByLabelText("Prominence")).toHaveValue(
			ProjectProminence.low
		)
		expect(screen.getByLabelText("Page")).toHaveValue(
			ProjectPageLayout.portfolio
		)
	})

	it("offers every prominence level and page layout, by name", () => {
		mockRouter()
		render(<ProjectForm />)

		const prominence = screen.getByLabelText("Prominence")
		const page = screen.getByLabelText("Page")
		expect(
			Array.from(prominence.querySelectorAll("option"), (o) => o.textContent)
		).toEqual(["High", "Medium", "Low"])
		expect(
			Array.from(page.querySelectorAll("option"), (o) => o.textContent)
		).toEqual(["Product page", "Portfolio page"])
	})

	it("does not show a delete button in create mode", () => {
		mockRouter()
		render(<ProjectForm />)
		expect(
			screen.queryByRole("button", { name: /delete/i })
		).not.toBeInTheDocument()
	})

	it("sends a POST request to /api/admin/projects on submit", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [url, options] = (global.fetch as ReturnType<typeof vi.fn>).mock
			.calls[0]
		expect(url).toBe("/api/admin/projects")
		expect(options.method).toBe("POST")
	})

	it("fills the slug from the name and sends it", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()

		expect(screen.getByLabelText("Slug")).toHaveValue("new-app")

		await clickSave()
		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		expect(JSON.parse(options.body).slug).toBe("new-app")
	})

	it("keeps a typed slug when the name changes afterwards", async () => {
		mockRouter()
		render(<ProjectForm />)
		const name = screen.getByLabelText(/^name$/i)
		const slug = screen.getByLabelText("Slug")

		await user.type(name, "Reckon")
		await user.clear(slug)
		await user.type(slug, "reckon-app")
		await user.type(name, " Time Tracker")

		expect(slug).toHaveValue("reckon-app")
	})

	it("leaves the slug empty for a name with no letters or digits", async () => {
		// Nothing to derive; `required` then makes the author type one, where
		// the old derived slug failed as a 400 after Save.
		mockRouter()
		render(<ProjectForm />)

		await user.type(screen.getByLabelText(/^name$/i), "計算機")

		const slug = screen.getByLabelText("Slug")
		expect(slug).toHaveValue("")
		expect(slug).toBeRequired()
	})

	it("sends the default placement when left untouched", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		const body = JSON.parse(options.body)
		expect(body.prominence).toBe(ProjectProminence.low)
		expect(body.pageLayout).toBe(ProjectPageLayout.portfolio)
		expect(body.status).toBe(ProjectStatus.live)
		expect(body.isOwnApp).toBe(false)
	})

	it("sends the chosen prominence, page layout and status", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()
		await user.selectOptions(
			screen.getByLabelText("Prominence"),
			ProjectProminence.high
		)
		await user.selectOptions(
			screen.getByLabelText("Page"),
			ProjectPageLayout.product
		)
		await user.selectOptions(
			screen.getByLabelText("Status"),
			ProjectStatus.comingSoon
		)
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		const body = JSON.parse(options.body)
		expect(body.prominence).toBe(ProjectProminence.high)
		expect(body.pageLayout).toBe(ProjectPageLayout.product)
		expect(body.status).toBe(ProjectStatus.comingSoon)
	})

	it("offers every status by name, in their declared order", () => {
		mockRouter()
		render(<ProjectForm />)

		const select = screen.getByLabelText("Status") as HTMLSelectElement

		expect(select).toHaveValue(ProjectStatus.live)
		expect(Array.from(select.options, (option) => option.textContent)).toEqual([
			"Coming soon",
			"Live",
			"Discontinued",
		])
	})

	it("navigates to the Projects tab after a successful save", async () => {
		const { push } = mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()
		await clickSave()

		await waitFor(() =>
			expect(push).toHaveBeenCalledWith("/admin?tab=projects")
		)
	})

	it("blocks submit and surfaces an error when no bucket is selected", async () => {
		// Disable the picker's auto-fill so the form sees the real
		// empty-on-mount state — this is the path the previous hidden
		// `required` input used to guard. Form is now the gate.
		mockPickerConfig.autoFill = "off"
		mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()
		await clickSave()

		expect(
			await screen.findByText(/pick a platform bucket/i)
		).toBeInTheDocument()
		expect(global.fetch).not.toHaveBeenCalled()
	})

	it("blocks submit and surfaces an error when a bucket is selected but no tags", async () => {
		// Bucket-only auto-fill: the form sees `state.bucket != null` AND
		// `state.platformTags.length === 0`, which is the second gate in
		// `handleSubmit`. The real picker can't produce this combo (it
		// prunes/keeps tags through a bucket switch and only renders chips
		// for the current bucket), but the schema still needs the
		// belt-and-braces check, so the form must too.
		mockPickerConfig.autoFill = "bucket-only"
		mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()
		await clickSave()

		expect(
			await screen.findByText(/pick at least one platform tag/i)
		).toBeInTheDocument()
		expect(global.fetch).not.toHaveBeenCalled()
	})

	it("shows 'Saving…' while the request is in-flight", async () => {
		mockRouter()
		global.fetch = vi.fn().mockReturnValue(new Promise(() => {}))

		render(<ProjectForm />)
		await fillRequiredFields()
		await clickSave()

		expect(screen.getByRole("button", { name: /saving/i })).toBeInTheDocument()
	})

	it("includes an added FAQ (without the client-only _key) in the POST body", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm />)
		await fillRequiredFields()

		await user.click(screen.getByRole("button", { name: /add faq/i }))
		await user.type(screen.getByLabelText("FAQ question"), "Is it free?")
		await user.type(
			screen.getByPlaceholderText(/answer \(markdown supported\)/i),
			"Yes."
		)

		await clickSave()
		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())

		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		const payload = JSON.parse(options.body)
		expect(payload.faqs).toEqual([
			{ question: "Is it free?", answer: "Yes.", sortOrder: 0 },
		])
	})
})

// #endregion

// #region Save gate while uploading

describe("ProjectForm — uploads in flight", () => {
	const saveButton = () => screen.getByRole("button", { name: /save project/i })

	it("disables Save while an image upload is in flight", async () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)

		await user.click(
			screen.getByRole("button", { name: "Start upload: Icon URL" })
		)

		expect(saveButton()).toBeDisabled()
	})

	it("enables Save again once the upload finishes", async () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)

		await user.click(
			screen.getByRole("button", { name: "Start upload: Icon URL" })
		)
		await user.click(
			screen.getByRole("button", { name: "Finish upload: Icon URL" })
		)

		expect(saveButton()).toBeEnabled()
	})

	it("keeps Save disabled until every concurrent upload finishes", async () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)

		await user.click(
			screen.getByRole("button", { name: "Start upload: Icon URL" })
		)
		await user.click(
			screen.getByRole("button", { name: "Start upload: Hero image URL" })
		)
		await user.click(
			screen.getByRole("button", { name: "Finish upload: Icon URL" })
		)

		expect(saveButton()).toBeDisabled()

		await user.click(
			screen.getByRole("button", { name: "Finish upload: Hero image URL" })
		)

		expect(saveButton()).toBeEnabled()
	})
})

// #endregion

// #region Unsaved changes

describe("ProjectForm — unsaved changes", () => {
	it("starts with no unsaved changes in edit mode", () => {
		// The initial state builds fresh `_key` UUIDs on every render; only the
		// first render's must count as the baseline.
		mockRouter()
		render(
			<ProjectForm
				initialData={{
					...initialData,
					links: [{ label: "Site", url: "https://example.com", sortOrder: 0 }],
					faqs: [{ question: "Why?", answer: "Because.", sortOrder: 0 }],
				}}
			/>
		)

		expect(isUnloadGuarded()).toBe(false)
	})

	it("counts sort-order text that isn't committed yet as an edit", async () => {
		// Clearing the field leaves `state.sortOrder` untouched until blur.
		mockRouter()
		render(<ProjectForm initialData={initialData} />)

		await user.clear(screen.getByLabelText(/sort order/i))

		expect(isUnloadGuarded()).toBe(true)
	})

	it("counts an upload in flight as an edit", async () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)

		await user.click(
			screen.getByRole("button", { name: "Start upload: Icon URL" })
		)

		expect(isUnloadGuarded()).toBe(true)
	})

	it("stops guarding once the save succeeds", async () => {
		mockRouter()
		mockFetchOk()
		render(<ProjectForm initialData={initialData} />)

		await user.type(screen.getByLabelText(/^name$/i), " 2")

		expect(isUnloadGuarded()).toBe(true)

		await clickSave()

		await waitFor(() => expect(isUnloadGuarded()).toBe(false))
	})

	// The assertions are in `expectFailedSave`, which the lint rule can't see into.
	// eslint-disable-next-line sonarjs/assertions-in-tests
	it("shows the API's error and stays on the form, still guarded, when the save fails", async () => {
		const { push } = mockRouter()
		mockFetchError(409, { error: "Name already taken" })
		render(<ProjectForm initialData={initialData} />)

		await user.type(screen.getByLabelText(/^name$/i), " 2")
		await clickSave()

		await expectFailedSave({
			message: "Name already taken (HTTP 409)",
			push,
			saveButton: /save project/i,
		})
	})

	// The assertions are in `expectLockedWhileSaving`, which the lint rule can't
	// see into.
	// eslint-disable-next-line sonarjs/assertions-in-tests
	it("locks the form while a save runs, and unlocks it when the save fails", async () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)

		await expectLockedWhileSaving({ user, saveButton: /save project/i })
	})
})

// #endregion

// #region Edit mode (with initialData)

describe("ProjectForm — edit mode", () => {
	it("pre-fills the name field from initialData", () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)
		expect(screen.getByLabelText<HTMLInputElement>(/^name$/i).value).toBe(
			"Existing App"
		)
	})

	it("selects the stored prominence and page layout", () => {
		mockRouter()
		render(
			<ProjectForm
				initialData={{
					...initialData,
					pageLayout: ProjectPageLayout.product,
				}}
			/>
		)

		expect(screen.getByLabelText("Prominence")).toHaveValue(
			ProjectProminence.medium
		)
		expect(screen.getByLabelText("Page")).toHaveValue(ProjectPageLayout.product)
	})

	it("says a discontinued project shows under More projects when its level would put it elsewhere", () => {
		mockRouter()
		render(
			<ProjectForm
				initialData={{ ...initialData, status: ProjectStatus.discontinued }}
			/>
		)

		expect(screen.getByLabelText("Status")).toHaveValue(
			ProjectStatus.discontinued
		)
		expect(screen.getByLabelText("Prominence")).toHaveAccessibleDescription(
			DISCONTINUED_PLACEMENT_HINT
		)
		expect(screen.getByLabelText("Status")).toHaveAccessibleDescription(
			DISCONTINUED_PLACEMENT_HINT
		)
	})

	it("leaves the hint out for a live or coming-soon project, and for a discontinued one at low", () => {
		mockRouter()
		const { unmount } = render(<ProjectForm initialData={initialData} />)

		expect(screen.queryByText(DISCONTINUED_PLACEMENT_HINT)).toBeNull()
		unmount()

		const comingSoon = render(
			<ProjectForm
				initialData={{ ...initialData, status: ProjectStatus.comingSoon }}
			/>
		)

		expect(screen.queryByText(DISCONTINUED_PLACEMENT_HINT)).toBeNull()
		comingSoon.unmount()

		render(
			<ProjectForm
				initialData={{
					...initialData,
					prominence: ProjectProminence.low,
					status: ProjectStatus.discontinued,
				}}
			/>
		)

		expect(screen.queryByText(DISCONTINUED_PLACEMENT_HINT)).toBeNull()
		expect(screen.getByLabelText("Prominence")).not.toHaveAttribute(
			"aria-describedby"
		)
	})

	it("shows and hides the hint as the status and the level change", async () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)

		await user.selectOptions(
			screen.getByLabelText("Status"),
			ProjectStatus.discontinued
		)
		expect(screen.getByText(DISCONTINUED_PLACEMENT_HINT)).toBeInTheDocument()

		await user.selectOptions(
			screen.getByLabelText("Status"),
			ProjectStatus.comingSoon
		)
		expect(screen.queryByText(DISCONTINUED_PLACEMENT_HINT)).toBeNull()

		await user.selectOptions(
			screen.getByLabelText("Status"),
			ProjectStatus.discontinued
		)
		expect(screen.getByText(DISCONTINUED_PLACEMENT_HINT)).toBeInTheDocument()

		await user.selectOptions(
			screen.getByLabelText("Prominence"),
			ProjectProminence.low
		)
		expect(screen.queryByText(DISCONTINUED_PLACEMENT_HINT)).toBeNull()
	})

	it("checks the Own app checkbox when isOwnApp is true", () => {
		mockRouter()
		render(<ProjectForm initialData={{ ...initialData, isOwnApp: true }} />)
		expect(screen.getByRole("checkbox", { name: "Own app" })).toBeChecked()
	})

	it("sends the toggled Own app checkbox as isOwnApp in the payload", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm initialData={initialData} />)
		await user.click(screen.getByRole("checkbox", { name: "Own app" }))
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		expect(JSON.parse(options.body).isOwnApp).toBe(true)
	})

	it("shows the delete button in edit mode", () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)
		expect(screen.getByRole("button", { name: /delete/i })).toBeInTheDocument()
	})

	it("sends a PUT request to /api/admin/projects/:id on submit", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm initialData={initialData} />)
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [url, options] = (global.fetch as ReturnType<typeof vi.fn>).mock
			.calls[0]
		expect(url).toBe(`/api/admin/projects/${initialData.id}`)
		expect(options.method).toBe("PUT")
	})

	it("shows the slug read-only and leaves it alone when the name changes", async () => {
		mockRouter()
		render(<ProjectForm initialData={initialData} />)
		const slug = screen.getByLabelText("Slug")

		await user.type(screen.getByLabelText(/^name$/i), " Pro")

		expect(slug).toHaveAttribute("readonly")
		expect(slug).toHaveValue("existing-app")
	})

	it("does not send a slug on update", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm initialData={initialData} />)
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		expect(JSON.parse(options.body)).not.toHaveProperty("slug")
	})

	it("navigates to the Projects tab after a successful delete", async () => {
		const { push } = mockRouter()
		// DELETE returns 204 (no body), ok=true
		global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 204 })
		vi.stubGlobal("confirm", vi.fn().mockReturnValue(true))

		render(<ProjectForm initialData={initialData} />)
		await user.click(screen.getByRole("button", { name: /delete/i }))

		await waitFor(() =>
			expect(push).toHaveBeenCalledWith("/admin?tab=projects")
		)
	})

	it("does not delete when the user cancels the confirm dialog", async () => {
		mockRouter()
		mockFetchOk()
		vi.stubGlobal("confirm", vi.fn().mockReturnValue(false))

		render(<ProjectForm initialData={initialData} />)
		await user.click(screen.getByRole("button", { name: /delete/i }))

		expect(global.fetch).not.toHaveBeenCalled()
	})
})

// #endregion

// #region sortOrder display state

describe("ProjectForm — sortOrder field", () => {
	it.each([
		["left empty", "", undefined],
		["given a position", "1", 0],
	])(
		"puts a new project last unless given a position: %s",
		async (_case, typed, expected) => {
			mockRouter()
			mockFetchOk()

			render(<ProjectForm />)
			await fillRequiredFields()
			const sortOrder = screen.getByLabelText(/sort order/i)
			expect(sortOrder).toHaveValue(null)

			// Typed and cleared first: empty again still means last.
			await user.type(sortOrder, "7")
			await user.clear(sortOrder)

			if (typed !== "") {
				await user.type(sortOrder, typed)
			}

			await clickSave()

			await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
			const [, options] = vi.mocked(global.fetch).mock.calls[0]
			expect(JSON.parse(String(options?.body)).sortOrder).toBe(expected)
		}
	)

	it("commits a valid position to the payload, counted from 1 as in the list", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm initialData={initialData} />)
		const sortOrder = screen.getByLabelText<HTMLInputElement>(/sort order/i)
		expect(sortOrder).toHaveValue(initialData.sortOrder + 1)
		await user.clear(sortOrder)
		await user.type(sortOrder, "5")
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		const payload = JSON.parse(options.body)
		expect(payload.sortOrder).toBe(4)
	})

	it("does not silently coerce invalid input to 0 (regression: empty + tab)", async () => {
		// Pre-fix: clearing the input committed sortOrder=0, erasing the prior
		// value. Now invalid input is held in the display until blur, then
		// snaps back to the last committed value, leaving state untouched.
		mockRouter()
		mockFetchOk()

		render(<ProjectForm initialData={initialData} />)
		const sortOrder = screen.getByLabelText<HTMLInputElement>(/sort order/i)
		await user.clear(sortOrder)
		// Tab away to trigger blur and snap-back.
		await user.tab()

		expect(sortOrder.value).toBe(String(initialData.sortOrder + 1))

		await clickSave()
		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		const payload = JSON.parse(options.body)
		expect(payload.sortOrder).toBe(initialData.sortOrder)
	})

	it("submits the latest typed value when a digit-only edit precedes submit without blur", async () => {
		// Submit can fire before blur. A valid position is committed as it's
		// typed, so it ships either way.
		mockRouter()
		mockFetchOk()

		render(<ProjectForm initialData={initialData} />)
		const sortOrder = screen.getByLabelText<HTMLInputElement>(/sort order/i)
		await user.clear(sortOrder)
		await user.type(sortOrder, "5")
		// No blur — go straight to submit.
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		const payload = JSON.parse(options.body)
		expect(payload.sortOrder).toBe(4)
	})

	it("shows the position it ships when the text is cleared without blur", async () => {
		mockRouter()
		mockFetchOk()

		render(<ProjectForm initialData={initialData} />)
		const sortOrder = screen.getByLabelText<HTMLInputElement>(/sort order/i)
		await user.clear(sortOrder)
		await user.type(sortOrder, "5")
		await user.clear(sortOrder)
		// No blur — go straight to submit while text is "".
		await clickSave()

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		const [, options] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
		const payload = JSON.parse(options.body)
		// The last valid edit ships (position 5, stored as 4), and the visible
		// input snaps back to it, so the two agree.
		expect(payload.sortOrder).toBe(4)
		expect(sortOrder.value).toBe("5")
	})
})

// #endregion
