import { render, screen, waitFor } from "@testing-library/react"
import { useRouter } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { setHasUnsavedChanges } from "@/lib/client/unsavedChanges"
import { setupUser } from "@/test/user"
import AdminNav from "./AdminNav"

const user = setupUser()

vi.mock("next/navigation", () => ({
	useRouter: vi.fn(),
}))

function mockRouter() {
	const push = vi.fn()
	const refresh = vi.fn()
	vi.mocked(useRouter).mockReturnValue({
		push,
		refresh,
	} as unknown as ReturnType<typeof useRouter>)

	return { push, refresh }
}

beforeEach(() => {
	vi.resetAllMocks()
})

describe("AdminNav — handleLogout", () => {
	it.each([
		["a successful logout", { ok: true, status: 200 }],
		["a session that had already expired", { ok: false, status: 401 }],
	])(
		"redirects to /admin/login, drops the cached admin pages and stays locked on %s",
		async (_case, response) => {
			const { push, refresh } = mockRouter()
			global.fetch = vi.fn().mockResolvedValue(response)

			render(<AdminNav />)
			const button = screen.getByRole("button", { name: /logout/i })
			await user.click(button)

			await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/login"))
			expect(refresh).toHaveBeenCalledOnce()
			expect(button).toBeDisabled()
		}
	)

	it("stays when a form has unsaved changes and the admin cancels", async () => {
		// Logout is a button, so the form's link guard never sees it.
		const { push } = mockRouter()
		global.fetch = vi.fn()
		vi.stubGlobal("confirm", vi.fn().mockReturnValue(false))
		const form = Symbol("form")
		setHasUnsavedChanges(form, true)

		render(<AdminNav />)
		await user.click(screen.getByRole("button", { name: /logout/i }))

		expect(window.confirm).toHaveBeenCalledOnce()
		expect(global.fetch).not.toHaveBeenCalled()
		expect(push).not.toHaveBeenCalled()

		setHasUnsavedChanges(form, false)
		vi.unstubAllGlobals()
	})

	it("logs out without asking when nothing is unsaved", async () => {
		mockRouter()
		global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 })
		vi.stubGlobal("confirm", vi.fn())

		render(<AdminNav />)
		await user.click(screen.getByRole("button", { name: /logout/i }))

		expect(window.confirm).not.toHaveBeenCalled()
		expect(global.fetch).toHaveBeenCalledOnce()

		vi.unstubAllGlobals()
	})

	it("blocks the redirect and surfaces an error on a non-ok response", async () => {
		// Pre-fix bug: a 401/500 logout silently redirected to /admin/login while
		// the session cookie may still be alive on the server. Now: error shown,
		// no redirect, user can retry.
		const { push } = mockRouter()
		global.fetch = vi.fn().mockResolvedValue({
			ok: false,
			status: 500,
			headers: new Headers({ "content-type": "application/json" }),
			json: () => Promise.resolve({ error: "Internal server error" }),
		})

		render(<AdminNav />)
		await user.click(screen.getByRole("button", { name: /logout/i }))

		await waitFor(() =>
			expect(screen.getByRole("alert")).toHaveTextContent(
				/Internal server error \(HTTP 500\)/
			)
		)
		expect(push).not.toHaveBeenCalled()
	})

	it("blocks the redirect and surfaces an error on a network failure", async () => {
		const { push } = mockRouter()
		global.fetch = vi.fn().mockRejectedValue(new Error("Network down"))

		render(<AdminNav />)
		await user.click(screen.getByRole("button", { name: /logout/i }))

		await waitFor(() =>
			expect(screen.getByRole("alert")).toHaveTextContent(/network error/i)
		)
		expect(push).not.toHaveBeenCalled()
	})

	it("re-enables the logout button after a failed attempt so the user can retry", async () => {
		mockRouter()
		global.fetch = vi.fn().mockResolvedValue({
			ok: false,
			status: 500,
			headers: new Headers({ "content-type": "application/json" }),
			json: () => Promise.resolve({ error: "Internal server error" }),
		})

		render(<AdminNav />)
		const button = screen.getByRole("button", { name: /logout/i })
		await user.click(button)

		await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument())
		expect(button).not.toBeDisabled()
	})

	it("logs a warn line on a network rejection (so a flapping logout is debuggable)", async () => {
		mockRouter()
		global.fetch = vi.fn().mockRejectedValue(new Error("Network down"))

		render(<AdminNav />)
		await user.click(screen.getByRole("button", { name: /logout/i }))

		await waitFor(() =>
			expect(vi.mocked(console.warn)).toHaveBeenCalledWith(
				"[admin:AdminNav] logout failed",
				expect.any(Error)
			)
		)
	})

	it("aborts the in-flight logout on unmount", async () => {
		mockRouter()
		let capturedSignal: AbortSignal | undefined
		global.fetch = vi.fn().mockImplementation((_url, options) => {
			capturedSignal = options.signal
			return new Promise(() => {})
		})

		const { unmount } = render(<AdminNav />)
		await user.click(screen.getByRole("button", { name: /logout/i }))

		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce())
		expect(capturedSignal?.aborted).toBe(false)

		unmount()

		expect(capturedSignal?.aborted).toBe(true)
	})
})
