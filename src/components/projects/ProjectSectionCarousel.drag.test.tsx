import { act, render } from "@testing-library/react"
import { useReducedMotion } from "framer-motion"
import { beforeEach, describe, expect, it, vi } from "vitest"
import ProjectSectionCarousel from "./ProjectSectionCarousel"
import type GalleryTrack from "./GalleryTrack"
import type { GalleryImage } from "@/lib/client/gallery"
import type { PanInfo } from "framer-motion"
import type { ComponentProps } from "react"

type TrackProps = ComponentProps<typeof GalleryTrack>

const WIDTH = 400

// Framer's drag needs real layout, so the strip is replaced and its drag end is
// called by hand.
const track = vi.hoisted(() => ({ props: null as unknown }))

vi.mock("./GalleryTrack", () => ({
	default: (props: unknown) => {
		track.props = props

		return null
	},
}))

vi.mock("@/components/ui/useElementSize", () => ({
	useElementSize: () => ({ width: WIDTH, height: 300 }),
}))

vi.mock("framer-motion", async (importOriginal) => ({
	...(await importOriginal<typeof import("framer-motion")>()),
	useReducedMotion: vi.fn(() => false),
}))

beforeEach(() => {
	vi.mocked(useReducedMotion).mockReturnValue(false)
})

const images: GalleryImage[] = [0, 1, 2].map((localIndex) => ({
	key: `image-${localIndex}`,
	url: `/${localIndex}.jpg`,
	caption: null,
	groupIndex: 0,
	localIndex,
	groupTitle: "MyApp",
	alt: null,
}))

function trackProps(): TrackProps {
	return track.props as TrackProps
}

function renderAt(index: number) {
	const onSelectImage = vi.fn()

	render(
		<ProjectSectionCarousel
			images={images}
			index={index}
			canNavigate
			galleryLabel="MyApp"
			onSelectImage={onSelectImage}
			onEnlarge={vi.fn()}
		/>
	)

	return onSelectImage
}

/** Lets go of a drag `offset` px from where it started. */
function release(index: number, offset: number, velocity: number) {
	const { x, onDragEnd } = trackProps()
	const info = {
		point: { x: 0, y: 0 },
		delta: { x: 0, y: 0 },
		offset: { x: offset, y: 0 },
		velocity: { x: velocity, y: 0 },
	} satisfies PanInfo

	act(() => {
		x.set(-index * WIDTH + offset)
		onDragEnd?.(null, info)
	})
}

describe("ProjectSectionCarousel drag", () => {
	it("moves to the slide a drag settles on", () => {
		const onSelectImage = renderAt(0)

		release(0, -250, 0)

		expect(onSelectImage).toHaveBeenCalledWith(1)
	})

	it("stays when a drag past the middle is flicked back", () => {
		const onSelectImage = renderAt(0)

		release(0, -250, 600)

		expect(onSelectImage).not.toHaveBeenCalled()
	})

	it("returns to the slide without an animation under reduced motion", () => {
		vi.mocked(useReducedMotion).mockReturnValue(true)
		renderAt(1)

		release(1, -30, 0)

		expect(trackProps().x.get()).toBe(-WIDTH)
	})
})
