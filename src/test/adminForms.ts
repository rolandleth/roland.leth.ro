import { screen } from "@testing-library/react"
import { expect, type Mock } from "vitest"
import { mockFetchPending } from "@/test/mocks/adminRequests"
import { isUnloadGuarded } from "@/test/unsavedChanges"
import type { setupUser } from "@/test/user"

type FormControl =
	HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement

/**
 * Asserts the state an admin form must be left in after a failed save: the
 * server's message announced as an alert, Save usable again, no navigation
 * away, and the unsaved-changes guard still armed — the edits were not stored.
 *
 * `message` is the exact text `readErrorMessage` renders, status suffix
 * included, so a stub that drops the status fails here instead of passing on
 * a loose match.
 */
export async function expectFailedSave({
	message,
	push,
	saveButton,
}: {
	message: string
	push: Mock
	saveButton: RegExp
}) {
	expect(await screen.findByText(message)).toHaveAttribute("role", "alert")
	expect(screen.getByRole("button", { name: saveButton })).toBeEnabled()
	expect(push).not.toHaveBeenCalled()
	expect(isUnloadGuarded()).toBe(true)
}

/**
 * Saves the rendered admin form and asserts that every control in it is locked
 * while the request runs: an edit made then would miss the save, and the
 * navigation after it would drop the edit. The save then fails, and each
 * control must be as usable as it was before.
 *
 * The form must be valid, or the browser's own check stops the submit.
 */
export async function expectLockedWhileSaving({
	user,
	saveButton,
}: {
	user: ReturnType<typeof setupUser>
	saveButton: RegExp
}) {
	const failSave = mockFetchPending()
	const save = screen.getByRole("button", { name: saveButton })
	const controls = Array.from(
		save
			.closest("form")
			?.querySelectorAll<FormControl>("input, select, textarea, button") ?? []
	)
	const usable = controls.filter((control) => !control.disabled)

	// The Save button alone would pass on a form that locks nothing else.
	expect(usable.length).toBeGreaterThan(1)

	await user.click(save)
	expect(global.fetch).toHaveBeenCalledOnce()

	for (const control of controls) {
		expect(control).toBeDisabled()
	}

	failSave()
	await screen.findByRole("alert")

	for (const control of usable) {
		expect(control).toBeEnabled()
	}
}
