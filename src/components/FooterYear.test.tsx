import { act } from "@testing-library/react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import FooterYear from "./FooterYear"
import type { Root } from "react-dom/client"

describe("FooterYear", () => {
	let container: HTMLDivElement
	let root: Root | null = null

	beforeEach(() => {
		vi.useFakeTimers()
		container = document.createElement("div")
		document.body.appendChild(container)
	})

	afterEach(() => {
		act(() => root?.unmount())
		root = null
		container.remove()
		vi.useRealTimers()
	})

	/** Prerenders in one year and hydrates in another, as a static page does. */
	function hydrateAcrossYears(renderedYear: number, visitedYear: number) {
		const onRecoverableError = vi.fn()

		vi.setSystemTime(new Date(renderedYear, 5, 15))
		container.innerHTML = renderToString(
			<FooterYear renderedYear={renderedYear} />
		)
		const prerenderedText = container.textContent

		vi.setSystemTime(new Date(visitedYear, 5, 15))
		act(() => {
			root = hydrateRoot(
				container,
				<FooterYear renderedYear={renderedYear} />,
				{ onRecoverableError }
			)
		})

		return { prerenderedText, onRecoverableError }
	}

	it("shows the visitor's year on a page prerendered the year before", () => {
		const { prerenderedText } = hydrateAcrossYears(2026, 2027)

		expect(prerenderedText).toBe("2026")
		expect(container.textContent).toBe("2027")
	})

	it("hydrates without a mismatch when the year has changed", () => {
		const { onRecoverableError } = hydrateAcrossYears(2026, 2027)

		expect(onRecoverableError).not.toHaveBeenCalled()
	})

	it("keeps the prerendered year when it is still current", () => {
		hydrateAcrossYears(2026, 2026)

		expect(container.textContent).toBe("2026")
	})
})
