import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import Typewriter from "./Typewriter"

beforeEach(() => {
	vi.useFakeTimers()
})

afterEach(() => {
	vi.useRealTimers()
})

function typedText(container: HTMLElement) {
	return container.querySelector("[data-typed]")?.textContent
}

describe("Typewriter", () => {
	it("types a phrase, erases it and goes on to the next", async () => {
		const { container } = render(
			<Typewriter
				phrases={["ab", "cd"]}
				typeSpeed={10}
				eraseSpeed={10}
				pauseAfterType={10}
				pauseAfterErase={10}
			/>
		)
		const seen = new Set<string>()

		for (let step = 0; step < 12; step += 1) {
			await act(() => vi.advanceTimersByTimeAsync(10))
			seen.add(typedText(container) ?? "")
		}

		expect(seen).toContain("ab")
		expect(seen).toContain("cd")
	})

	it("gives screen readers every phrase at once, not the letters", () => {
		render(<Typewriter phrases={["iOS developer", "Engineering leader"]} />)

		expect(
			screen.getByText("iOS developer, Engineering leader")
		).toBeInTheDocument()
	})

	it("hides the animated text from screen readers", () => {
		const { container } = render(<Typewriter phrases={["iOS developer"]} />)

		expect(
			container.querySelector("[data-typed]")?.closest("[aria-hidden]")
		).toBeInstanceOf(HTMLElement)
	})
})
