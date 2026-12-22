import { render } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fadeUp } from "@/lib/client/motion"
import { PAGE_SIZE } from "@/lib/utils/pagination"
import AnimatedCard from "./AnimatedCard"

vi.mock("@/lib/client/motion", () => ({ fadeUp: vi.fn(() => ({})) }))

/** The delay the card at `index` asks for. */
function delayAt(index: number): number | undefined {
	vi.mocked(fadeUp).mockClear()
	render(<AnimatedCard index={index}>card</AnimatedCard>)

	return vi.mocked(fadeUp).mock.calls[0][0]
}

beforeEach(() => {
	vi.mocked(fadeUp).mockClear()
})

describe("AnimatedCard", () => {
	it("delays each card of a page a little more than the one before", () => {
		expect(delayAt(0)).toBe(0)
		expect(delayAt(PAGE_SIZE - 1)).toBeGreaterThan(delayAt(1) ?? 0)
	})

	it("stops adding delay past a page's worth of cards", () => {
		expect(delayAt(100)).toBe(delayAt(PAGE_SIZE - 1))
	})
})
