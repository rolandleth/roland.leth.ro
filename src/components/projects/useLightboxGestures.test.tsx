import { act, renderHook } from "@testing-library/react"
import { useReducedMotion } from "framer-motion"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useLightboxGestures } from "./useLightboxGestures"
import type { PointerEvent as ReactPointerEvent } from "react"

vi.mock("framer-motion", async (importOriginal) => ({
	...(await importOriginal<typeof import("framer-motion")>()),
	useReducedMotion: vi.fn(() => false),
}))

const WIDTH = 400
const HEIGHT = 400

interface HookProps {
	isOpen: boolean
	index: number
}

beforeEach(() => {
	// Reduced motion makes every settle instant, so most tests can read where
	// the strip ends up. The tests about springs turn it off.
	vi.mocked(useReducedMotion).mockReturnValue(true)
})

function pointer(
	clientX: number,
	{ id = 1, time = 0, clientY = 200 } = {}
): ReactPointerEvent {
	// Only the fields the handlers read.
	return {
		pointerId: id,
		clientX,
		clientY,
		timeStamp: time,
		pointerType: "touch",
	} as ReactPointerEvent
}

/** A stage holding the current slide's image, `natural` pixels in size. */
function makeStage(natural = { width: WIDTH, height: HEIGHT }) {
	const stage = document.createElement("div")
	const slide = document.createElement("div")
	const image = document.createElement("img")

	slide.setAttribute("data-active-slide", "")
	Object.defineProperty(image, "naturalWidth", { value: natural.width })
	Object.defineProperty(image, "naturalHeight", { value: natural.height })
	slide.append(image)
	stage.append(slide)
	vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(
		new DOMRect(0, 0, WIDTH, HEIGHT)
	)

	return stage
}

function setup(
	initialProps: HookProps = { isOpen: true, index: 1 },
	stage = makeStage()
) {
	const onStep = vi.fn()
	const view = renderHook(
		(props: HookProps) =>
			useLightboxGestures({ ...props, count: 4, canNavigate: true, onStep }),
		{ initialProps }
	)

	act(() => view.result.current.setStage(stage))

	return { ...view, onStep }
}

// #region Strip position

describe("useLightboxGestures strip position", () => {
	it("opens on the chosen image without sliding across the others", () => {
		vi.mocked(useReducedMotion).mockReturnValue(false)
		const { result, rerender } = setup({ isOpen: false, index: 0 })

		rerender({ isOpen: true, index: 3 })

		expect(result.current.x.get()).toBe(-3 * WIDTH)
	})

	it("stays on the last image while it fades out", () => {
		// The product page's index falls back to 0 as it closes.
		const { result, rerender } = setup({ isOpen: true, index: 3 })

		rerender({ isOpen: false, index: 0 })

		expect(result.current.x.get()).toBe(-3 * WIDTH)
	})

	it("slides when paging while open", () => {
		vi.mocked(useReducedMotion).mockReturnValue(false)
		const { result, rerender } = setup({ isOpen: true, index: 1 })

		rerender({ isOpen: true, index: 2 })

		expect(result.current.x.get()).toBe(-WIDTH)
		expect(result.current.x.isAnimating()).toBe(true)
	})
})

// #endregion

// #region Swipe

describe("useLightboxGestures swipe", () => {
	it("pages on a drag past the threshold", () => {
		const { result, onStep } = setup()
		const { handlers } = result.current

		act(() => {
			handlers.onPointerDown(pointer(300))
			handlers.onPointerMove(pointer(200, { time: 500 }))
			handlers.onPointerUp(pointer(200, { time: 500 }))
		})

		expect(onStep).toHaveBeenCalledWith(1)
	})

	it("puts the strip back, without paging, when the browser cancels the touch", () => {
		const { result, onStep } = setup()
		const { handlers } = result.current

		act(() => {
			handlers.onPointerDown(pointer(300))
			handlers.onPointerMove(pointer(200, { time: 500 }))
			handlers.onPointerCancel(pointer(200, { time: 500 }))
		})

		expect(onStep).not.toHaveBeenCalled()
		expect(result.current.x.get()).toBe(-WIDTH)
	})

	it("doesn't page on a tap while the strip is still sliding", () => {
		vi.mocked(useReducedMotion).mockReturnValue(false)
		const { result, rerender, onStep } = setup()
		rerender({ isOpen: true, index: 2 })
		const { handlers } = result.current

		act(() => {
			handlers.onPointerDown(pointer(200))
			handlers.onPointerUp(pointer(200, { time: 50 }))
		})

		expect(onStep).not.toHaveBeenCalled()
	})

	it("stops a running slide when a finger lands on it", () => {
		vi.mocked(useReducedMotion).mockReturnValue(false)
		const { result, rerender } = setup()
		rerender({ isOpen: true, index: 2 })

		act(() => result.current.handlers.onPointerDown(pointer(200)))

		expect(result.current.x.isAnimating()).toBe(false)
	})
})

// #endregion

// #region Zoom

describe("useLightboxGestures zoom", () => {
	it("centres the strip when a drag turns into a pinch", () => {
		const { result } = setup()
		const { handlers } = result.current

		act(() => {
			handlers.onPointerDown(pointer(200))
			handlers.onPointerMove(pointer(170, { time: 20 }))
			handlers.onPointerDown(pointer(300, { id: 2, time: 40 }))
		})

		expect(result.current.x.get()).toBe(-WIDTH)
	})

	it("opens the same image at fit size after it was closed zoomed in", () => {
		const { result, rerender } = setup()
		const { handlers } = result.current

		act(() => {
			handlers.onDoubleClick({
				clientX: 200,
				clientY: 200,
				preventDefault: () => undefined,
			} as React.MouseEvent)
		})
		expect(result.current.isZoomed).toBe(true)

		rerender({ isOpen: false, index: 1 })
		rerender({ isOpen: true, index: 1 })

		expect(result.current.isZoomed).toBe(false)
		expect(result.current.slideStyle.scale.get()).toBe(1)
	})

	it("forgets a finger that was still down when it closed", () => {
		// Its `pointerup` never arrives: the stage is gone.
		const { result, rerender, onStep } = setup()
		act(() => result.current.handlers.onPointerDown(pointer(200)))

		rerender({ isOpen: false, index: 1 })
		rerender({ isOpen: true, index: 1 })
		const { handlers } = result.current
		act(() => {
			handlers.onPointerDown(pointer(300, { id: 2 }))
			handlers.onPointerMove(pointer(200, { id: 2, time: 500 }))
			handlers.onPointerUp(pointer(200, { id: 2, time: 500 }))
		})

		expect(onStep).toHaveBeenCalledWith(1)
	})

	it("stops the pan at the image's edge, not the stage's", () => {
		// A 2:1 image in a square stage is 200px tall at fit size, so at 2.5x it's
		// 500px tall and only 50px hang over each side.
		const { result } = setup(undefined, makeStage({ width: 800, height: 400 }))
		const { handlers } = result.current

		act(() => {
			handlers.onDoubleClick({
				clientX: 200,
				clientY: 200,
				preventDefault: () => undefined,
			} as React.MouseEvent)
		})
		act(() => {
			handlers.onPointerDown(pointer(200))
			handlers.onPointerMove(pointer(200, { clientY: 900, time: 20 }))
		})

		expect(result.current.slideStyle.y.get()).toBe(50)
	})
})

// #endregion
