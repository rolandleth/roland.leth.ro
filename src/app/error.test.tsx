import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { setupUser } from "@/test/user"
import InlineError from "./error"

const user = setupUser()

beforeEach(() => {
	vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("InlineError", () => {
	it("renders the title and the back-home link", () => {
		render(<InlineError error={new Error("boom")} retry={vi.fn()} />)

		expect(
			screen.getByRole("heading", { name: /something went wrong/i })
		).toBeInTheDocument()
		expect(screen.getByRole("link", { name: /back home/i })).toHaveAttribute(
			"href",
			"/"
		)
	})

	it("fetches the page again when the user clicks Try again", async () => {
		// `retry`, not `reset`: `reset` renders the same failed result again.
		const retry = vi.fn()
		render(<InlineError error={new Error("boom")} retry={retry} />)

		await user.click(screen.getByRole("button", { name: /try again/i }))

		expect(retry).toHaveBeenCalledTimes(1)
	})

	it("logs the error to the console for debugging", () => {
		const error = new Error("boom")
		render(<InlineError error={error} retry={vi.fn()} />)

		expect(console.error).toHaveBeenCalledWith("[app:error]", error)
	})

	// Locks the dev-journal decision: the digest is intentionally not surfaced
	// without external error aggregation. Re-introduce paired with Sentry-or-equivalent.
	it("does not render the error digest", () => {
		const error = Object.assign(new Error("boom"), {
			digest: "abc123def456abcdef0123456789",
		})
		const { container } = render(<InlineError error={error} retry={vi.fn()} />)

		expect(container.textContent).not.toContain(error.digest)
		expect(container.textContent).not.toMatch(/[a-f0-9]{8,}/)
	})
})
