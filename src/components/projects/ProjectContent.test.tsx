import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import {
	PlatformBucket,
	PlatformTag,
	ProjectPageLayout,
	ProjectProminence,
	ProjectStatus,
} from "@/generated/prisma/enums"
import { EMPTY_PRODUCT_PAGE_FIELDS, textSectionFields } from "@/test/fixtures"
import { setupUser } from "@/test/user"
import ProjectContent from "./ProjectContent"
import type { ProjectDetail } from "@/lib/db/projects"

const user = setupUser()

vi.mock("next/image", () => ({
	default: (props: Record<string, unknown>) => {
		// eslint-disable-next-line @next/next/no-img-element
		return <img alt={props.alt as string} src={props.src as string} />
	},
}))

type ProjectSection = ProjectDetail["sections"][number]
type ProjectImage = ProjectSection["images"][number]

function makeImage(id: number, caption: string): ProjectImage {
	return {
		id,
		sectionId: 1,
		url: `/${id}.jpg`,
		caption,
		alt: null,
		sortOrder: id,
	}
}

function makeSection(
	id: number,
	title: string,
	overrides: Partial<ProjectSection> = {}
): ProjectSection {
	return {
		id,
		projectId: 1,
		title,
		description: `Description for ${title}`,
		sortOrder: id - 1,
		...textSectionFields(),
		images: [],
		...overrides,
	}
}

function makeProject(overrides: Partial<ProjectDetail> = {}): ProjectDetail {
	return {
		id: 1,
		name: "Test Project",
		slug: "test",
		summary: "A test project.",
		metaTitle: null,
		keywords: [],
		offers: null,
		applicationCategory: null,
		icon: null,
		cardImage: null,
		ogImage: null,
		heroImage: null,
		bucket: PlatformBucket.iOS,
		platformTags: [PlatformTag.iOS],
		role: null,
		accentColor: null,
		prominence: ProjectProminence.low,
		pageLayout: ProjectPageLayout.portfolio,
		status: ProjectStatus.live,
		isOwnApp: false,
		...EMPTY_PRODUCT_PAGE_FIELDS,
		date: null,
		sortOrder: 0,
		createdAt: new Date(),
		updatedAt: new Date(),
		sections: [],
		links: [],
		faqs: [],
		...overrides,
	}
}

describe("ProjectContent — tablist keyboard nav (Phase 8 a11y)", () => {
	function renderTabs() {
		const sections = [
			makeSection(1, "Overview"),
			makeSection(2, "Features"),
			makeSection(3, "Tech"),
		]

		return render(
			<ProjectContent
				project={makeProject({ sections })}
				renderedDescriptions={sections.map((s) => (
					<p key={s.id}>{s.description}</p>
				))}
				renderedFaqAnswers={[]}
				guides={[]}
			/>
		)
	}

	it("starts with the first tab selected and the rest tabIndex=-1 (roving)", () => {
		renderTabs()
		const tabs = screen.getAllByRole("tab")
		expect(tabs).toHaveLength(3)
		expect(tabs[0]).toHaveAttribute("aria-selected", "true")
		expect(tabs[0]).toHaveAttribute("tabindex", "0")
		expect(tabs[1]).toHaveAttribute("tabindex", "-1")
		expect(tabs[2]).toHaveAttribute("tabindex", "-1")
	})

	it("ArrowRight moves selection + focus to the next tab", async () => {
		renderTabs()
		const tabs = screen.getAllByRole("tab")
		tabs[0].focus()
		await user.keyboard("{ArrowRight}")
		expect(tabs[1]).toHaveAttribute("aria-selected", "true")
		expect(tabs[1]).toHaveAttribute("tabindex", "0")
	})

	it("ArrowLeft wraps from the first tab to the last", async () => {
		renderTabs()
		const tabs = screen.getAllByRole("tab")
		tabs[0].focus()
		await user.keyboard("{ArrowLeft}")
		expect(tabs[2]).toHaveAttribute("aria-selected", "true")
	})

	it("ArrowRight wraps from the last tab to the first", async () => {
		renderTabs()
		const tabs = screen.getAllByRole("tab")
		tabs[2].focus()
		// Click first to make ArrowRight target the third tab, then it should wrap.
		await user.click(tabs[2])
		await user.keyboard("{ArrowRight}")
		expect(tabs[0]).toHaveAttribute("aria-selected", "true")
	})

	it("Home jumps to the first tab, End jumps to the last", async () => {
		renderTabs()
		const tabs = screen.getAllByRole("tab")
		await user.click(tabs[1])

		await user.keyboard("{End}")
		expect(tabs[2]).toHaveAttribute("aria-selected", "true")

		await user.keyboard("{Home}")
		expect(tabs[0]).toHaveAttribute("aria-selected", "true")
	})
})

describe("ProjectContent — section panel", () => {
	function renderSections(...titles: string[]) {
		const sections = titles.map((title, i) => makeSection(i + 1, title))

		render(
			<ProjectContent
				project={makeProject({ sections })}
				renderedDescriptions={sections.map((s) => (
					<p key={s.id}>{s.description}</p>
				))}
				renderedFaqAnswers={[]}
				guides={[]}
			/>
		)
	}

	// Not `toBeVisible`: the page fades in from opacity 0, which counts as
	// invisible for everything in it.
	function isHidden(text: string) {
		return screen.getByText(text).closest("[hidden]") != null
	}

	it("points every tab at a panel that exists", () => {
		renderSections("Overview", "Features")
		const panel = screen.getByRole("tabpanel")

		for (const tab of screen.getAllByRole("tab")) {
			expect(tab).toHaveAttribute("aria-controls", panel.id)
		}
	})

	it("names the panel after the selected tab", async () => {
		renderSections("Overview", "Features")

		await user.click(screen.getByRole("tab", { name: "Features" }))

		expect(
			screen.getByRole("tabpanel", { name: "Features" })
		).toBeInTheDocument()
	})

	it("keeps every description in the page and shows the selected one", async () => {
		// The hidden ones are there for crawlers.
		renderSections("Overview", "Features")

		expect(isHidden("Description for Overview")).toBe(false)
		expect(isHidden("Description for Features")).toBe(true)

		await user.click(screen.getByRole("tab", { name: "Features" }))

		expect(isHidden("Description for Overview")).toBe(true)
		expect(isHidden("Description for Features")).toBe(false)
	})

	it("isn't a tab panel when there are no tabs", () => {
		renderSections("Overview")

		expect(screen.queryByRole("tabpanel")).not.toBeInTheDocument()
		expect(isHidden("Description for Overview")).toBe(false)
	})
})

describe("ProjectContent — null accentColor", () => {
	// Regression guard for the icon-fallback color-mix: a previous version
	// interpolated the raw nullable `accentColor` instead of the `accent`
	// fallback constant, producing `color-mix(in srgb, undefined 15%, ...)` —
	// invalid CSS that browsers silently drop.
	it("does not interpolate undefined/null into any style attribute when accentColor is missing and no icon is provided", () => {
		const { container } = render(
			<ProjectContent
				project={makeProject({ icon: null, accentColor: null })}
				renderedDescriptions={[]}
				renderedFaqAnswers={[]}
				guides={[]}
			/>
		)

		const styleAttrs = Array.from(container.querySelectorAll("[style]"))
			.map((el) => el.getAttribute("style") ?? "")
			.join("\n")

		expect(styleAttrs).not.toMatch(/undefined/)
		expect(styleAttrs).not.toMatch(/\bnull\b/)
	})
})

describe("ProjectContent — cross-section gallery navigation", () => {
	// Section "Alpha" has two images, "Beta" one — enough to exercise both the
	// within-section step and the boundary crossing.
	function renderGallery() {
		const sections = [
			makeSection(1, "Alpha", {
				images: [makeImage(11, "Alpha one"), makeImage(12, "Alpha two")],
			}),
			makeSection(2, "Beta", { images: [makeImage(21, "Beta one")] }),
		]

		return render(
			<ProjectContent
				project={makeProject({ sections })}
				renderedDescriptions={sections.map((s) => (
					<p key={s.id}>{s.description}</p>
				))}
				renderedFaqAnswers={[]}
				guides={[]}
			/>
		)
	}

	// The on-page carousel has no arrows; the only chevrons live in the
	// fullscreen lightbox, which is where cross-section walking happens.
	it("has no arrows on the in-page carousel", () => {
		renderGallery()
		expect(
			screen.queryByRole("button", { name: /next image/i })
		).not.toBeInTheDocument()
	})

	it("keeps the section panel (and its continuous carousel) mounted across a section change", async () => {
		// Guards the cross-section swipe animation: keying the panel on the section
		// remounts the carousel every time the active section changes, snapping its
		// slide strip back to 0 and springing across every slide. Same panel node
		// before and after proves the strip's identity — and its motion state —
		// survives the crossing.
		renderGallery()
		const panelBefore = screen.getByRole("tabpanel")

		await user.click(screen.getByRole("tab", { name: "Beta" }))

		expect(screen.getByRole("tabpanel")).toBe(panelBefore)
	})

	it("steps through a section's images, then crosses into the next section", async () => {
		renderGallery()
		await user.click(screen.getByRole("button", { name: /enlarge alpha one/i }))
		const dialog = screen.getByRole("dialog")
		expect(within(dialog).getByAltText("Alpha one")).toBeInTheDocument()

		const next = within(dialog).getByRole("button", { name: /next image/i })
		await user.click(next)
		expect(within(dialog).getByAltText("Alpha two")).toBeInTheDocument()

		// Past the last image of Alpha, Next crosses into Beta and selects its tab.
		await user.click(next)
		expect(within(dialog).getByAltText("Beta one")).toBeInTheDocument()
		expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute(
			"aria-selected",
			"true"
		)
	})

	it("crosses backward to the previous section's last image", async () => {
		renderGallery()
		await user.click(screen.getByRole("tab", { name: "Beta" }))
		await user.click(screen.getByRole("button", { name: /enlarge beta one/i }))
		const dialog = screen.getByRole("dialog")

		// Prev from Beta's first image lands on Alpha's last image.
		await user.click(
			within(dialog).getByRole("button", { name: /previous image/i })
		)
		expect(within(dialog).getByAltText("Alpha two")).toBeInTheDocument()
		expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute(
			"aria-selected",
			"true"
		)
	})

	it("scrolls the newly active tab into view when the lightbox crosses sections", async () => {
		renderGallery()
		const tablist = screen.getByRole("tablist")
		const betaTab = screen.getByRole("tab", { name: "Beta" })
		// The tab ends 60px past the list's right edge.
		vi.spyOn(tablist, "getBoundingClientRect").mockReturnValue(
			new DOMRect(0, 0, 200, 40)
		)
		vi.spyOn(betaTab, "getBoundingClientRect").mockReturnValue(
			new DOMRect(180, 0, 80, 40)
		)
		// Only the tab list may move: `scrollIntoView` also scrolls the window
		// when the tabs are off screen, which a dot or an arrow under a tall
		// screenshot can leave them.
		const scrollIntoView = vi.fn()
		betaTab.scrollIntoView = scrollIntoView

		await user.click(screen.getByRole("button", { name: /enlarge alpha one/i }))
		const dialog = screen.getByRole("dialog")
		const next = within(dialog).getByRole("button", { name: /next image/i })
		await user.click(next) // Alpha two
		await user.click(next) // crosses into Beta

		expect(tablist.scrollLeft).toBe(60)
		expect(scrollIntoView).not.toHaveBeenCalled()
	})

	it("returns focus to the button that opened the lightbox when nothing was paged", async () => {
		renderGallery()
		await user.click(screen.getByRole("button", { name: /enlarge alpha one/i }))
		await user.keyboard("{Escape}")

		expect(
			screen.getByRole("button", { name: /enlarge alpha one/i })
		).toHaveFocus()
	})

	it("focuses the slide the lightbox was closed on, after paging", async () => {
		// The button that opened it is gone: only the centred slide is one.
		renderGallery()
		await user.click(screen.getByRole("button", { name: /enlarge alpha one/i }))
		await user.keyboard("{ArrowRight}{ArrowRight}{Escape}")

		expect(
			screen.getByRole("button", { name: /enlarge beta one/i })
		).toHaveFocus()
	})
})

describe("ProjectContent — FAQ", () => {
	type ProjectFaqItem = ProjectDetail["faqs"][number]

	function makeFaq(id: number, question: string): ProjectFaqItem {
		return { id, projectId: 1, question, answer: `Answer ${id}`, sortOrder: id }
	}

	it("renders the FAQ section with each question when faqs are present", () => {
		const faqs = [makeFaq(1, "Is it free?"), makeFaq(2, "Does it sync?")]

		render(
			<ProjectContent
				project={makeProject({ faqs })}
				renderedDescriptions={[]}
				renderedFaqAnswers={faqs.map((f) => (
					<p key={f.id}>{f.answer}</p>
				))}
				guides={[]}
			/>
		)

		expect(
			screen.getByRole("heading", { name: "FAQ", level: 2 })
		).toBeInTheDocument()
		expect(
			screen.getByRole("button", { name: /is it free/i })
		).toBeInTheDocument()
		expect(
			screen.getByRole("button", { name: /does it sync/i })
		).toBeInTheDocument()
	})

	it("omits the FAQ section entirely when there are no faqs", () => {
		render(
			<ProjectContent
				project={makeProject({ faqs: [] })}
				renderedDescriptions={[]}
				renderedFaqAnswers={[]}
				guides={[]}
			/>
		)

		expect(
			screen.queryByRole("heading", { name: "FAQ" })
		).not.toBeInTheDocument()
	})
})

describe("ProjectContent — guides", () => {
	const guideItems = [
		{
			slug: "making-better-decisions",
			title: "Making better decisions",
			description: "A method for judging your own calls honestly.",
			meta: "3 guides",
		},
		{
			slug: "how-calibrated-are-you",
			title: "How calibrated are you",
			description: "A self-test.",
			meta: "4 min read",
		},
	]

	it("renders the guides section with a link per entry", () => {
		render(
			<ProjectContent
				project={makeProject({ faqs: [] })}
				renderedDescriptions={[]}
				renderedFaqAnswers={[]}
				guides={guideItems}
			/>
		)

		expect(
			screen.getByRole("heading", { name: "Guides", level: 2 })
		).toBeInTheDocument()
		expect(
			screen.getByRole("link", { name: "Making better decisions" })
		).toHaveAttribute("href", "/guides/making-better-decisions")
		expect(
			screen.getByRole("link", { name: "How calibrated are you" })
		).toHaveAttribute("href", "/guides/how-calibrated-are-you")
	})

	it("nests entry headings under the section heading", () => {
		render(
			<ProjectContent
				project={makeProject({ faqs: [] })}
				renderedDescriptions={[]}
				renderedFaqAnswers={[]}
				guides={guideItems}
			/>
		)

		expect(
			screen.getByRole("heading", { name: "Making better decisions", level: 3 })
		).toBeInTheDocument()
	})

	it("omits the guides section entirely when the project has none", () => {
		render(
			<ProjectContent
				project={makeProject({ faqs: [] })}
				renderedDescriptions={[]}
				renderedFaqAnswers={[]}
				guides={[]}
			/>
		)

		expect(
			screen.queryByRole("heading", { name: "Guides" })
		).not.toBeInTheDocument()
	})

	// The plan puts guides below the content and above the FAQ; pinned so a
	// future reorder is a deliberate choice rather than a merge artifact.
	it("places the guides section above the FAQ", () => {
		const faqs = [
			{
				id: 1,
				projectId: 1,
				question: "Is it free?",
				answer: "Yes",
				sortOrder: 0,
			},
		]

		const { container } = render(
			<ProjectContent
				project={makeProject({ faqs })}
				renderedDescriptions={[]}
				renderedFaqAnswers={[<p key={1}>Yes</p>]}
				guides={guideItems}
			/>
		)

		const headings = Array.from(container.querySelectorAll("h2")).map(
			(h) => h.textContent
		)

		expect(headings.indexOf("Guides")).toBeGreaterThanOrEqual(0)
		expect(headings.indexOf("Guides")).toBeLessThan(headings.indexOf("FAQ"))
	})
})

describe("ProjectContent — store CTA", () => {
	function makeLink(
		id: number,
		label: string,
		url: string
	): ProjectDetail["links"][number] {
		return { id, projectId: 1, label, url, sortOrder: id }
	}

	const storeLink = makeLink(
		1,
		"Mac App Store",
		"https://apps.apple.com/app/id123"
	)
	const guideItems = [
		{
			slug: "a-guide",
			title: "A guide",
			description: "A guide description.",
			meta: "2 min read",
		},
	]

	function renderWithLinks(
		links: ProjectDetail["links"],
		guides: typeof guideItems = [],
		overrides: Partial<ProjectDetail> = {}
	) {
		return render(
			<ProjectContent
				project={makeProject({ links, ...overrides })}
				renderedDescriptions={[]}
				renderedFaqAnswers={[]}
				guides={guides}
			/>
		)
	}

	it("prefixes storefront links with 'Get on' and leaves other links bare", () => {
		renderWithLinks([
			storeLink,
			makeLink(2, "GitHub", "https://github.com/rolandleth/test"),
		])

		expect(
			screen.getAllByRole("link", { name: "Get on Mac App Store" }).length
		).toBeGreaterThanOrEqual(1)
		expect(screen.getByRole("link", { name: "GitHub" })).toBeInTheDocument()
		expect(
			screen.queryByRole("link", { name: "Get on GitHub" })
		).not.toBeInTheDocument()
	})

	it("repeats the store CTA below the content, above the guides", () => {
		renderWithLinks([storeLink], guideItems)

		const ctas = screen.getAllByRole("link", { name: "Get on Mac App Store" })
		expect(ctas).toHaveLength(2)
		expect(ctas[1]).toHaveAttribute("href", storeLink.url)

		// The repeated CTA must sit before the guides section in DOM order.
		const guidesHeading = screen.getByRole("heading", {
			name: "Guides",
			level: 2,
		})
		expect(
			ctas[1].compareDocumentPosition(guidesHeading) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy()
	})

	it("omits the repeated CTA when no link points at a storefront", () => {
		renderWithLinks([
			makeLink(1, "GitHub", "https://github.com/rolandleth/test"),
		])

		expect(screen.getAllByRole("link", { name: "GitHub" })).toHaveLength(1)
		expect(
			screen.queryByRole("link", { name: /Get on/ })
		).not.toBeInTheDocument()
	})

	it("omits the badge and the repeated CTA for an own app with no storefront link", () => {
		// The existing no-storefront case above isn't an own app; this one is, so
		// the "Download on" and badge branches both have to stay off.
		renderWithLinks(
			[makeLink(1, "GitHub", "https://github.com/rolandleth/test")],
			[],
			{ isOwnApp: true }
		)

		expect(screen.getAllByRole("link", { name: "GitHub" })).toHaveLength(1)
		expect(
			screen.queryByRole("link", { name: /Download on|Get on/ })
		).not.toBeInTheDocument()
	})

	// With no guides, the repeated CTA has to land above the FAQ instead — the
	// placement assertion above only pins it against the Guides heading.
	it("places the repeated CTA above the FAQ when the project has no guides", () => {
		renderWithLinks([storeLink], [], {
			faqs: [
				{
					id: 1,
					projectId: 1,
					question: "Is it free?",
					answer: "Yes",
					sortOrder: 0,
				},
			],
		})

		const ctas = screen.getAllByRole("link", { name: "Get on Mac App Store" })
		expect(ctas).toHaveLength(2)

		const faqHeading = screen.getByRole("heading", { name: "FAQ", level: 2 })
		expect(
			ctas[1].compareDocumentPosition(faqHeading) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy()
	})

	// A discontinued project keeps its storefront link reachable but stops
	// selling: bare label in the hero, no repeated CTA below the content.
	// A coming-soon project gets the same treatment: nothing to buy yet.
	it.each([
		[ProjectStatus.discontinued, "Discontinued"],
		[ProjectStatus.comingSoon, "Coming soon"],
	])(
		"drops the 'Get on' prefix and the repeated CTA for a %s project, and labels it",
		(status, label) => {
			renderWithLinks([storeLink], guideItems, { status })

			const links = screen.getAllByRole("link", { name: "Mac App Store" })
			expect(links).toHaveLength(1)
			expect(links[0]).toHaveAttribute("href", storeLink.url)
			expect(
				screen.queryByRole("link", { name: /Get on/ })
			).not.toBeInTheDocument()
			expect(screen.getByText(label)).toBeInTheDocument()
		}
	)

	it("shows no status label for a live project", () => {
		renderWithLinks([storeLink])

		expect(screen.queryByText("Coming soon")).not.toBeInTheDocument()
		expect(screen.queryByText("Discontinued")).not.toBeInTheDocument()
	})

	// `projectLinkSchema` validates `url` on write, so a malformed URL only
	// reaches here from a legacy or hand-edited row — exactly the case the
	// helper's catch branch exists for.
	it("treats a malformed URL as a non-store link", () => {
		renderWithLinks([makeLink(1, "Broken", "not-a-url")])

		expect(screen.getAllByRole("link", { name: "Broken" })).toHaveLength(1)
		expect(
			screen.queryByRole("link", { name: /Get on/ })
		).not.toBeInTheDocument()
	})

	// A project can list an iOS and a Mac listing, both on `apps.apple.com`. The
	// query returns links `sortOrder`-ascending, so the repeated CTA takes the
	// lowest one — the author picks the primary storefront by ordering the links.
	it("repeats the lowest-sortOrder storefront when a project has several", () => {
		renderWithLinks([
			makeLink(1, "App Store", "https://apps.apple.com/app/id111"),
			makeLink(2, "Mac App Store", "https://apps.apple.com/app/id222"),
		])

		expect(
			screen.getAllByRole("link", { name: "Get on App Store" })
		).toHaveLength(2)
		expect(
			screen.getAllByRole("link", { name: "Get on Mac App Store" })
		).toHaveLength(1)
	})

	// #region App Store badge

	const appStoreBadge = { name: "Download on the App Store" }
	const macAppStoreBadge = { name: "Download on the Mac App Store" }
	const iosListing = makeLink(
		1,
		"App Store",
		"https://apps.apple.com/app/id111"
	)

	it("renders the App Store badge instead of the pill on an own iOS app, in both spots", () => {
		renderWithLinks(
			[iosListing, makeLink(2, "GitHub", "https://github.com/rolandleth/test")],
			guideItems,
			{ isOwnApp: true, bucket: PlatformBucket.iOS }
		)

		const badges = screen.getAllByRole("link", appStoreBadge)
		expect(badges).toHaveLength(2)
		for (const badge of badges) {
			expect(badge).toHaveAttribute("href", iosListing.url)
		}
		expect(screen.getByRole("link", { name: "GitHub" })).toBeInTheDocument()
		expect(
			screen.queryByRole("link", { name: /Get on|^App Store$/ })
		).not.toBeInTheDocument()
	})

	it("renders the Mac App Store badge on an own Mac app", () => {
		renderWithLinks([storeLink], [], {
			isOwnApp: true,
			bucket: PlatformBucket.Mac,
			platformTags: [PlatformTag.macOS],
		})

		expect(screen.getAllByRole("link", macAppStoreBadge)).toHaveLength(2)
		expect(screen.queryByRole("link", appStoreBadge)).not.toBeInTheDocument()
	})

	// The theme is a class on `<html>`, so both variants ship and CSS picks one;
	// the images are decorative so only the link's label names the control.
	it("ships the light and dark artwork as decorative images inside the badge link", () => {
		renderWithLinks([storeLink], [], {
			isOwnApp: true,
			bucket: PlatformBucket.Mac,
		})

		const [badge] = screen.getAllByRole("link", macAppStoreBadge)
		const images = Array.from(badge.querySelectorAll("img"))
		expect(images.map((image) => image.getAttribute("src"))).toEqual([
			"/images/app-store/mas-black.svg",
			"/images/app-store/mas-white.svg",
		])
		for (const image of images) {
			expect(image).toHaveAttribute("alt", "")
		}
	})

	it("keeps the 'Get on' pill on a storefront link when the project isn't an own app", () => {
		renderWithLinks([iosListing], [], {
			isOwnApp: false,
			bucket: PlatformBucket.iOS,
		})

		expect(
			screen.getAllByRole("link", { name: "Get on App Store" })
		).toHaveLength(2)
		expect(screen.queryByRole("link", appStoreBadge)).not.toBeInTheDocument()
	})

	it("renders the generic App Store badge on an own app outside the iOS and Mac buckets", () => {
		renderWithLinks([storeLink], [], {
			isOwnApp: true,
			bucket: PlatformBucket.Web,
			platformTags: [PlatformTag.Frontend],
		})

		expect(screen.getAllByRole("link", appStoreBadge)).toHaveLength(2)
		expect(screen.queryByRole("link", macAppStoreBadge)).not.toBeInTheDocument()
		expect(
			screen.queryByRole("link", { name: /Get on/ })
		).not.toBeInTheDocument()
	})

	// The bucket names one store, so its badge could name the wrong one on
	// either listing; the generic App Store badge is right for both.
	it("renders the generic App Store badge on every storefront link of an own app with several", () => {
		const macListing = makeLink(
			2,
			"Mac App Store",
			"https://apps.apple.com/app/id222"
		)
		renderWithLinks([iosListing, macListing], [], {
			isOwnApp: true,
			bucket: PlatformBucket.Mac,
		})

		// Both in the hero; the repeated CTA has the first one only.
		expect(
			screen
				.getAllByRole("link", appStoreBadge)
				.map((badge) => badge.getAttribute("href"))
		).toEqual([iosListing.url, macListing.url, iosListing.url])
		expect(screen.queryByRole("link", macAppStoreBadge)).not.toBeInTheDocument()
		expect(
			screen.queryByRole("link", { name: /Download on (Mac )?App Store$/ })
		).not.toBeInTheDocument()
	})

	// The badge asserts the app is on sale, which the Discontinued badge
	// contradicts — same reasoning as dropping the "Get on" prefix.
	it("drops the badge and the repeated CTA for a discontinued own app", () => {
		renderWithLinks([storeLink], guideItems, {
			isOwnApp: true,
			bucket: PlatformBucket.Mac,
			status: ProjectStatus.discontinued,
		})

		const links = screen.getAllByRole("link", { name: "Mac App Store" })
		expect(links).toHaveLength(1)
		expect(links[0]).toHaveAttribute("href", storeLink.url)
		expect(screen.queryByRole("link", macAppStoreBadge)).not.toBeInTheDocument()
		expect(
			screen.queryByRole("link", { name: /Get on/ })
		).not.toBeInTheDocument()
	})

	// Older rows link to the pre-2019 storefront host.
	it("treats a legacy itunes.apple.com listing as a storefront", () => {
		renderWithLinks(
			[
				makeLink(
					1,
					"App Store",
					"https://itunes.apple.com/ro/app/id1492111259"
				),
			],
			[],
			{ isOwnApp: true, bucket: PlatformBucket.iOS }
		)

		expect(screen.getAllByRole("link", appStoreBadge)).toHaveLength(2)
	})

	// #endregion
})
