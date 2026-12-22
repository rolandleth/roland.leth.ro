import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readStoredTheme, THEME_STORAGE_KEY } from "@/lib/client/theme"
import ThemeScript from "./ThemeScript"

/** Runs the script the page ships, as the browser would while parsing. */
function runThemeScript(): void {
	const source = renderToStaticMarkup(<ThemeScript />)
		.replace(/^<script>/, "")
		.replace(/<\/script>$/, "")

	// eslint-disable-next-line sonarjs/code-eval -- the source is our own static script, and running it is the point of the test
	new Function(source)()
}

/** The class the page should have once `readStoredTheme` has its say. */
function expectedClass(isSystemDark: boolean): string {
	const theme = readStoredTheme()

	if (theme === "system") {
		return isSystemDark ? "dark" : "light"
	}

	return theme
}

function stubSystemTheme(isDark: boolean): void {
	vi.stubGlobal(
		"matchMedia",
		vi.fn(() => ({ matches: isDark }))
	)
}

beforeEach(() => {
	document.documentElement.className = ""
	window.localStorage.clear()
})

afterEach(() => {
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
	document.documentElement.className = ""
	window.localStorage.clear()
})

describe("ThemeScript", () => {
	describe.each([true, false])("with the system dark: %s", (isSystemDark) => {
		beforeEach(() => {
			stubSystemTheme(isSystemDark)
		})

		it.each(["dark", "light", "system", "purple", "", null])(
			"agrees with readStoredTheme on a stored %j",
			(stored) => {
				if (stored !== null) {
					window.localStorage.setItem(THEME_STORAGE_KEY, stored)
				}

				runThemeScript()

				expect(document.documentElement.className).toBe(
					expectedClass(isSystemDark)
				)
			}
		)

		it("follows the system when storage is blocked", () => {
			vi.stubGlobal("localStorage", {
				getItem: () => {
					throw new Error("blocked")
				},
				clear: () => {},
			})

			runThemeScript()

			expect(document.documentElement.className).toBe(
				isSystemDark ? "dark" : "light"
			)
		})
	})
})
