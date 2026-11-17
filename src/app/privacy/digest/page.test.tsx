import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import DigestPrivacyPage from "./page"

describe("Digest privacy page", () => {
	it("asks readers to contact us, at Digest's address", () => {
		render(<DigestPrivacyPage />)

		expect(screen.getByRole("link", { name: "contact us" })).toHaveAttribute(
			"href",
			"mailto:roland+digest@leth.ro"
		)
	})

	it("links to the terms of use from Related", () => {
		render(<DigestPrivacyPage />)

		expect(screen.getByRole("link", { name: "Terms of use" })).toHaveAttribute(
			"href",
			"/terms/digest"
		)
	})

	// Digest sends the paired watch what it shows, gives iOS its template names
	// for Siri and Shortcuts, and a device backup can carry the journal too, so
	// data doesn't leave the device through iCloud alone; the list has to name
	// every way.
	it("names every way data leaves the device, the watch, Siri, Shortcuts and backups included", () => {
		const { container } = render(<DigestPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(
			screen.getByRole("heading", { level: 2, name: "Siri and Shortcuts" })
		).toBeInTheDocument()
		expect(text).toContain("Digest gives iOS the names of your templates")
		expect(text).toContain(
			"it only leaves your device through Apple's iCloud sync, to Digest on your paired Apple Watch and through Siri and Shortcuts, as described below, in a device backup, or in a file you export yourself."
		)
	})

	it("puts the Apple Watch section right after Siri and Shortcuts", () => {
		render(<DigestPrivacyPage />)

		const headings = screen
			.getAllByRole("heading", { level: 2 })
			.map((heading) => heading.textContent)
		const siriIndex = headings.indexOf("Siri and Shortcuts")

		expect(siriIndex).toBeGreaterThanOrEqual(0)
		expect(headings[siriIndex + 1]).toBe("Apple Watch")
	})

	// The watch shows what the iPhone sends it and logs back to the iPhone only;
	// the section names everything the iPhone sends, so a new field in the
	// watch's payload needs a line here too.
	it("says what the iPhone sends the watch, and that the watch's logs go only to the iPhone", () => {
		const { container } = render(<DigestPrivacyPage />)
		const text = (container.textContent ?? "").replace(/\s+/g, " ")

		expect(text).toContain(
			"your recent foods and your templates, with their names, their colors and your names for those colors"
		)
		expect(text).toContain(
			"while the fasting timer is on, the time of your last meal and your fasting target"
		)
		expect(text).toContain("settings such as whether stool logging is on")
		expect(text).toContain("The watch keeps the latest of these to show them.")
		expect(text).toContain(
			"What you log on the watch, a meal or a stool, is sent to Digest on your iPhone, which saves it in your journal. None of this reaches us."
		)
	})

	it("says what Pro is sold as, and that payment details never reach us", () => {
		const { container } = render(<DigestPrivacyPage />)

		expect(
			screen.getByRole("heading", { level: 2, name: "Purchases" })
		).toBeInTheDocument()
		expect(container.textContent).toMatch(
			/a monthly or yearly subscription, or a one-time purchase/
		)
		expect(container.textContent).toMatch(
			/We never receive or store your payment\s+details/
		)
	})

	it("says Health is read only, and the weight it reads goes nowhere", () => {
		const { container } = render(<DigestPrivacyPage />)

		expect(container.textContent).toMatch(/It never writes to Apple Health/)
		expect(container.textContent).toMatch(
			/isn't synced, isn't\s+included in exports/
		)
	})
})
