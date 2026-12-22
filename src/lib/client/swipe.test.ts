import { describe, expect, it } from "vitest"
import { resolveSwipeFromDelta } from "./swipe"

describe("resolveSwipeFromDelta", () => {
	it("pages on distance alone", () => {
		expect(resolveSwipeFromDelta(-51, 0)).toBe("next")
		expect(resolveSwipeFromDelta(51, 0)).toBe("prev")
	})

	it("pages on a short, fast flick", () => {
		expect(resolveSwipeFromDelta(-10, -401)).toBe("next")
		expect(resolveSwipeFromDelta(10, 401)).toBe("prev")
	})

	it("does nothing short of both thresholds", () => {
		expect(resolveSwipeFromDelta(-50, -400)).toBeNull()
		expect(resolveSwipeFromDelta(50, 400)).toBeNull()
	})

	it("cancels when a drag is flicked back the way it came", () => {
		expect(resolveSwipeFromDelta(-120, 600)).toBe("cancel")
		expect(resolveSwipeFromDelta(120, -600)).toBe("cancel")
	})

	it("still pages when the finger only drifts back a little at the end", () => {
		expect(resolveSwipeFromDelta(-120, 100)).toBe("next")
	})
})
