import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import WeeklyGymPrivacyPage from "./page"

describe("Weekly Gym privacy page", () => {
	it("asks readers to contact us, at Weekly Gym's address", () => {
		render(<WeeklyGymPrivacyPage />)

		expect(screen.getByRole("link", { name: "contact us" })).toHaveAttribute(
			"href",
			"mailto:roland+weeklygym@leth.ro"
		)
	})

	it("links to the terms of use from Related", () => {
		render(<WeeklyGymPrivacyPage />)

		expect(screen.getByRole("link", { name: "Terms of use" })).toHaveAttribute(
			"href",
			"/terms/weekly-gym"
		)
	})

	// The app gives iOS exercise names for Siri and the Action button, so the
	// page must not claim, as Digest's does, that data only leaves the device
	// through iCloud; and it must say what iOS gets.
	it("says what Siri gets, and never that data only leaves through iCloud", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)

		expect(container.textContent).toMatch(/gives iOS the names of this week/)
		expect(container.textContent).not.toMatch(/only leaves your device/)
	})

	// Sync follows the device's iCloud settings and the app has no switch of its
	// own, so the page states the condition and never that data stays on the device.
	it("says where data is stored, with the iCloud condition", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain(
			"while iCloud is on for Weekly Gym, in your own iCloud account"
		)
		expect(text).not.toMatch(/stays on your device/)
	})

	// Weekly Gym Pro keeps several plans and a rotation in the synced store, each
	// week records the plan it came from, and a deleted plan leaves a record
	// behind, so the page names all of it.
	it("says what it stores for plans and the rotation, and what deleting a plan keeps", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain("your plans, each with its name")
		expect(text).toContain(
			"your rotation of plans, with its order, whether it's on and the week it counts from"
		)
		expect(text).toContain("the day your weeks start on")
		expect(text).toContain(
			"a record of the plan stays, with its name and the date you deleted it"
		)
		expect(text).toContain(
			"Past weeks keep their copy of the plan and its name."
		)
	})

	// The note that a renewal should carry the rotation on lives beside the
	// Weekly Gym Pro answer, in the app's own defaults, and never syncs.
	it("keeps the renewal note on the device, with the Weekly Gym Pro answer", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain(
			"the app also keeps a note of that on the device until you get Weekly Gym Pro again"
		)
		expect(text).toContain("the app keeps the date it ended on the device")
		expect(text).toContain("None of this syncs")
	})

	// A set logged from a widget or control syncs only once the app opens, and
	// Siri gets the reply text; both are data handed beyond the app itself.
	it("says when a widget's set syncs, and what Weekly Gym gives Siri", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain(
			"reaches your other devices once you next open Weekly Gym on that device"
		)
		expect(text).toContain("each with its main muscles")
		expect(text).toContain(
			"it gives Siri the reply to show and say: the exercise, which set it was and its values."
		)
	})

	// The watch app (2026-12) gets this week and next from the iPhone and sends
	// back what is logged there, which the iPhone saves; Apple carries both ways,
	// so the page never says "directly". Without the watch app, watchOS 26 still
	// shows the iPhone's controls, which run on the iPhone.
	it("says what the iPhone sends the watch, where a watch log goes, and never 'directly'", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).not.toContain("Weekly Gym has no app on the watch")
		expect(text).toContain("this week's and next week's planned exercises")
		expect(text).toContain(
			"the values of the last set you logged of each of these exercises"
		)
		expect(text).toContain(
			"goes to Weekly Gym on your iPhone, which saves it and syncs it like any set you log there."
		)
		expect(text).toContain(
			"Apple carries what your iPhone and your watch send each other, and none of it reaches us."
		)
		expect(text).toContain(
			"a control you use there runs on your iPhone, which saves the set."
		)
		expect(text).not.toMatch(/directly|device to device/)
	})

	// Export logged sets writes a file the reader sends somewhere themselves, so
	// the page says what is in it, where it goes and how long the app keeps its
	// copy. Permissions used to end on "it has no export feature".
	it("says what the export writes, where the file goes and how long the app keeps it", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).not.toMatch(/no export/)
		expect(text).toContain("your location, your contacts or your camera.")
		expect(text).toContain(
			"writes every set you've logged to one CSV file on your device"
		)
		expect(text).toContain(
			"the set's day, weight, reps and seconds, with its exercise's name, its type and the ID Weekly Gym uses for it"
		)
		expect(text).toContain(
			"The file goes only where you choose to send it, and we never receive it."
		)
		expect(text).toContain(
			"keeps the file in its temporary storage until your next export or shared plan replaces it or iOS clears that storage"
		)
	})

	// Reminders are local notifications, set on each device from its own settings;
	// the page used to say that Weekly Gym never asks for notifications.
	it("says what a reminder holds, where it lives and when permission is asked", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain(
			"asks to send you notifications only if you turn on reminders"
		)
		expect(text).toContain(
			"A reminder holds the name of the day, how many sets are open, and the names of up to three of their exercises."
		)
		expect(text).toContain("are kept on that device and don't sync")
		expect(text).toContain(
			"prepares them on your device, up to four weeks ahead"
		)
		expect(text).toContain(
			"Turning reminders off removes the ones that haven't shown yet."
		)
	})

	// A note is one row per exercise in the synced store, and a cleared note
	// keeps an empty row (`ExerciseNote`), so the page names the notes among what
	// syncs and says what clearing one leaves.
	it("says what it stores for notes, and what clearing one keeps", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain(
			"and the notes you write on exercises, one per exercise"
		)
		expect(text).toContain(
			"When you clear a note, its text is removed, but an empty entry for the exercise stays"
		)
	})

	// A plan file (`PlanFile`) holds no weights, notes, logged sets, rotation or
	// week start, goes only where the reader sends it, and shares the export's
	// temporary folder. A file handed over by Mail, Messages or AirDrop leaves a
	// copy in the app's inbox that the app removes once it has read the file.
	it("says what a shared plan holds, where it goes, and what opening one touches", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain("Sharing and opening a plan")
		expect(text).toContain(
			"It holds no weights, notes, logged sets, rotation or week start."
		)
		expect(text).toContain(
			"The file goes only where you choose to send it, and we never receive it."
		)
		expect(text).toContain(
			"the app removes that copy once it has read the file"
		)
		expect(text).toContain(
			"A file you open in place, from Files for example, is left as it is."
		)
	})

	// The rating prompt is Apple's. The app's note of its last ask (the version
	// and the time) lives in the device's defaults and never syncs, and a rating
	// goes to Apple; the prompt is also one more thing Apple sends on the app's
	// behalf, so the sentence on network requests names it.
	it("says what the rating prompt keeps on the device, and where a rating goes", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain("through Apple's own rating prompt")
		expect(text).toContain(
			"the app keeps a note on your device of the version that last asked, and when"
		)
		expect(text).toContain(
			"The note doesn't sync, and nothing about it reaches us."
		)
		expect(text).toContain(
			"goes to Apple and is governed by Apple's Privacy Policy."
		)
		expect(text).toContain(
			"the rating prompt, and the App Store purchases and checks for Weekly Gym Pro, all handled by Apple"
		)
	})

	// Same rule as the terms: Weekly Gym Pro is named in full, and prices live in
	// the app, where the App Store shows them before a purchase.
	it("names Weekly Gym Pro in full and states no price", () => {
		const { container } = render(<WeeklyGymPrivacyPage />)
		const text = container.textContent ?? ""

		expect(text).toContain("Weekly Gym Pro")
		expect(text.replaceAll("Weekly Gym Pro", "")).not.toMatch(/\bPro\b/)
		expect(text).not.toMatch(/[$€£]/)
	})
})
