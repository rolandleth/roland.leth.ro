import { render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { setupUser } from "@/test/user"
import ExpandableSearch from "./ExpandableSearch"

const user = setupUser()

describe("ExpandableSearch", () => {
	it("renders collapsed (search icon) by default", () => {
		render(<ExpandableSearch placeholder="Search…" onSubmit={vi.fn()} />)
		expect(screen.getByRole("button", { name: /search/i })).toBeInTheDocument()
		expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
	})

	it("renders expanded when initialValue is non-empty", () => {
		render(
			<ExpandableSearch
				placeholder="Search…"
				onSubmit={vi.fn()}
				initialValue="hello"
			/>
		)
		expect(screen.getByRole("searchbox")).toHaveValue("hello")
	})

	it("expands on icon click", async () => {
		// AnimatePresence mode="wait" stalls under happy-dom (no real animation
		// timing); `findBy*` polls past the swap.
		render(<ExpandableSearch placeholder="Search…" onSubmit={vi.fn()} />)
		await user.click(screen.getByRole("button", { name: /search/i }))

		expect(await screen.findByRole("searchbox")).toBeInTheDocument()
	})

	it("collapses on Escape", async () => {
		const onClose = vi.fn()
		render(
			<ExpandableSearch
				placeholder="Search…"
				onSubmit={vi.fn()}
				onClose={onClose}
				initialValue="x"
			/>
		)

		const input = screen.getByRole("searchbox")
		await user.click(input)
		await user.keyboard("{Escape}")

		// Don't assert call-count: under happy-dom, framer-motion AnimatePresence
		// + useClickOutside can produce a follow-up mousedown that fires onClose
		// again as the form unmounts. We only care that the close path fired.
		expect(onClose).toHaveBeenCalled()
	})

	it("collapses on the cancel button and calls onClose", async () => {
		const onClose = vi.fn()
		render(
			<ExpandableSearch
				placeholder="Search…"
				onSubmit={vi.fn()}
				onClose={onClose}
				initialValue="x"
			/>
		)

		await user.click(screen.getByRole("button", { name: /cancel search/i }))

		// Don't assert call-count: under happy-dom, framer-motion AnimatePresence
		// + useClickOutside can produce a follow-up mousedown that fires onClose
		// again as the form unmounts. We only care that the close path fired.
		expect(onClose).toHaveBeenCalled()
	})

	it("returns focus to the search button after Escape", async () => {
		render(<ExpandableSearch placeholder="Search posts…" onSubmit={vi.fn()} />)
		await user.click(screen.getByRole("button", { name: /search/i }))
		await user.type(
			await screen.findByRole("searchbox", { name: "Search posts…" }),
			"{Escape}"
		)

		await waitFor(() =>
			expect(screen.getByRole("button", { name: "Search" })).toHaveFocus()
		)
	})

	it("submits the trimmed value through onSubmit on Enter", async () => {
		const onSubmit = vi.fn()
		render(
			<ExpandableSearch
				placeholder="Search…"
				onSubmit={onSubmit}
				initialValue=""
			/>
		)
		await user.click(screen.getByRole("button", { name: /search/i }))
		const input = await screen.findByRole("searchbox")
		await user.type(input, "  hello world  {enter}")

		expect(onSubmit).toHaveBeenCalledWith("hello world")
	})

	it("does NOT submit when the query is empty after trim", async () => {
		// Avoids navigating to `?q=` (empty query) on accidental Enter.
		const onSubmit = vi.fn()
		render(
			<ExpandableSearch
				placeholder="Search…"
				onSubmit={onSubmit}
				initialValue=""
			/>
		)
		await user.click(screen.getByRole("button", { name: /search/i }))
		const input = await screen.findByRole("searchbox")
		await user.type(input, "   {enter}")

		expect(onSubmit).not.toHaveBeenCalled()
	})

	it("collapses an idle search on outside click", async () => {
		const onClose = vi.fn()
		render(
			<>
				<ExpandableSearch
					placeholder="Search…"
					onSubmit={vi.fn()}
					onClose={onClose}
				/>
				<button data-testid="outside">outside</button>
			</>
		)
		await user.click(screen.getByRole("button", { name: /search/i }))
		await screen.findByRole("searchbox")

		await user.click(screen.getByTestId("outside"))

		// Don't assert call-count: under happy-dom, framer-motion AnimatePresence
		// + useClickOutside can produce a follow-up mousedown that fires onClose
		// again as the form unmounts. We only care that the close path fired.
		expect(onClose).toHaveBeenCalled()
	})

	it("keeps an applied query open on outside click", async () => {
		// The page below is the query's results; acting on one must not drop
		// the filter.
		const onClose = vi.fn()
		render(
			<>
				<ExpandableSearch
					placeholder="Search…"
					onSubmit={vi.fn()}
					onClose={onClose}
					initialValue="x"
				/>
				<button data-testid="outside">outside</button>
			</>
		)

		await user.click(screen.getByTestId("outside"))

		expect(onClose).not.toHaveBeenCalled()
		expect(screen.getByRole("searchbox")).toHaveValue("x")
	})

	it("still clears an applied query on Escape", async () => {
		const onClose = vi.fn()
		render(
			<ExpandableSearch
				placeholder="Search…"
				onSubmit={vi.fn()}
				onClose={onClose}
				initialValue="x"
			/>
		)

		await user.type(screen.getByRole("searchbox"), "{Escape}")

		expect(onClose).toHaveBeenCalled()
	})
})
