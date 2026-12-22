import { render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import HashHistorySync from "./HashHistorySync"

const PAGE_URL = "https://example.test/projects/reckon"

/** What the browser fires once an in-page link has changed the URL's hash. */
function fireHashChange(oldURL: string, newURL: string) {
	const event = new Event("hashchange")
	Object.assign(event, { oldURL, newURL })
	window.dispatchEvent(event)
}

describe("HashHistorySync", () => {
	beforeEach(() => {
		// A history entry made by a plain `<a href="#…">` starts with no state.
		window.history.replaceState(null, "")
	})

	afterEach(() => {
		vi.restoreAllMocks()
		window.history.replaceState(null, "")
	})

	it("hands a new hash entry to the router, with the URL it has to restore", () => {
		render(<HashHistorySync />)
		const replaceState = vi.spyOn(window.history, "replaceState")

		fireHashChange(PAGE_URL, `${PAGE_URL}#features`)

		// The URL argument is what makes Next adopt the entry: without one, its
		// patched `replaceState` writes the entry but never updates the router.
		expect(replaceState).toHaveBeenCalledExactlyOnceWith(
			null,
			"",
			window.location.href
		)
	})

	it("adopts a second hash on the same page too", () => {
		render(<HashHistorySync />)
		const replaceState = vi.spyOn(window.history, "replaceState")

		fireHashChange(`${PAGE_URL}#features`, `${PAGE_URL}#faq`)

		expect(replaceState).toHaveBeenCalledOnce()
	})

	it("leaves an entry the router already owns alone", () => {
		window.history.replaceState({ __NA: true }, "")
		render(<HashHistorySync />)
		const replaceState = vi.spyOn(window.history, "replaceState")

		fireHashChange(`${PAGE_URL}#features`, PAGE_URL)

		expect(replaceState).not.toHaveBeenCalled()
	})

	it.each([
		["another path", "https://example.test/blog/tech"],
		["another query", `${PAGE_URL}?ref=x`],
	])("ignores a jump from %s", (_label, oldURL) => {
		// The router still holds the page being left at that point, so adopting
		// the entry would tie this URL to the wrong page.
		render(<HashHistorySync />)
		const replaceState = vi.spyOn(window.history, "replaceState")

		fireHashChange(oldURL, `${PAGE_URL}#features`)

		expect(replaceState).not.toHaveBeenCalled()
	})

	it("stops listening once unmounted", () => {
		const { unmount } = render(<HashHistorySync />)
		const replaceState = vi.spyOn(window.history, "replaceState")
		unmount()

		fireHashChange(PAGE_URL, `${PAGE_URL}#features`)

		expect(replaceState).not.toHaveBeenCalled()
	})

	it("renders nothing", () => {
		const { container } = render(<HashHistorySync />)

		expect(container.firstChild).toBeNull()
	})
})
