import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import ContinuumPrivacyPage from "@/app/privacy/continuum/page"
import DigestPrivacyPage from "@/app/privacy/digest/page"
import ReckonPrivacyPage from "@/app/privacy/reckon/page"
import WeeklyGymPrivacyPage from "@/app/privacy/weekly-gym/page"
import AgeRangeRequest from "./AgeRangeRequest"

/** The rendered text with line wrapping collapsed, so phrases match across JSX line breaks. */
function renderedText(element: React.ReactElement): string {
	const { container } = render(element)

	return (container.textContent ?? "").replace(/\s+/g, " ")
}

describe("AgeRangeRequest", () => {
	// Where a law requires sharing, iOS usually answers the app without a prompt,
	// so the text must not promise that the reader is asked.
	it("says the app asks iOS, and that iOS may answer without asking the reader", () => {
		const text = renderedText(<AgeRangeRequest appName="Reckon" />)

		expect(text).toContain(
			"Where the law requires it, Reckon asks iOS for your age range, such as 13 to 15 or 18 and over."
		)
		expect(text).toContain(
			"iOS may share it without asking you, or check with you first."
		)
		expect(text).toContain("Reckon works the same for all ages")
	})

	// The apps drop the answer and store one flag in defaults that never sync.
	it("says the answer isn't used, kept or sent, and what stays on the device", () => {
		const text = renderedText(<AgeRangeRequest appName="Reckon" />)

		expect(text).toContain(
			"it doesn't use the answer, keep it or send it anywhere. It keeps only a note on your device that it asked, so that it doesn't ask again."
		)
		expect(text).toContain(
			"The note doesn't sync, and none of this reaches us."
		)
		expect(text).toContain("is governed by Apple's Privacy Policy.")
	})

	// Every app that asks says so on its own page, under its own name and the
	// system it runs on: Continuum is a Mac app, the others run on iOS.
	it.each([
		["Continuum", "macOS", ContinuumPrivacyPage],
		["Digest", "iOS", DigestPrivacyPage],
		["Reckon", "iOS", ReckonPrivacyPage],
		["Weekly Gym", "iOS", WeeklyGymPrivacyPage],
	])("is on %s's privacy page, asking %s", (appName, systemName, Page) => {
		const text = renderedText(<Page />)

		expect(text).toContain(`${appName} asks ${systemName} for your age range`)
	})

	it("names only macOS on the Mac app's page", () => {
		expect(renderedText(<ContinuumPrivacyPage />)).not.toContain("iOS")
	})

	// Weekly Gym's page lists everything Apple sends on the app's behalf, so the
	// request belongs there too.
	it("is among what Apple handles on Weekly Gym's page", () => {
		const text = renderedText(<WeeklyGymPrivacyPage />)

		expect(text).toMatch(
			/the age range request, the rating prompt, and [^.]+, all handled by Apple/
		)
	})
})
