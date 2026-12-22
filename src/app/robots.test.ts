import { beforeEach, describe, expect, it, vi } from "vitest"
import robots from "@/app/robots"
import type { MetadataRoute } from "next"

const BASE = "https://roland.leth.ro"

beforeEach(() => {
	vi.resetAllMocks()
})

// #region Rules

type Rule = {
	userAgent?: string | string[]
	allow?: string | string[]
	disallow?: string | string[]
}

function ruleFor(
	rules: MetadataRoute.Robots["rules"],
	userAgent: string
): Rule | undefined {
	const list = Array.isArray(rules) ? rules : [rules]

	return list.find((rule) => rule?.userAgent === userAgent)
}

describe("robots — rules", () => {
	it("exposes the allow-all rule and the CCBot partial block", async () => {
		const result = await robots()
		expect(result.rules).toEqual([
			{ userAgent: "*", allow: "/api/feed/", disallow: "/api/" },
			{
				userAgent: "CCBot",
				disallow: ["/api/", "/about$", "/life$", "/blog/life$", "/blog/life/"],
			},
		])
	})

	it("disallows /api/ as crawl-junk for all crawlers", async () => {
		const result = await robots()
		expect(ruleFor(result.rules, "*")?.disallow).toBe("/api/")
	})

	it("re-allows the public RSS feed under /api/feed/", async () => {
		const result = await robots()
		expect(ruleFor(result.rules, "*")?.allow).toBe("/api/feed/")
	})

	it("blocks the life posts and /api/ in CCBot's own group, the only one it reads", async () => {
		const result = await robots()
		const disallow = ruleFor(result.rules, "CCBot")?.disallow

		expect(disallow).toContain("/api/")
		expect(disallow).toContain("/blog/life$")
		expect(disallow).toContain("/blog/life/")
		// `$`-anchored so the block can't leak onto a future `/lifestyle`.
		expect(disallow).toContain("/life$")
		expect(disallow).toContain("/about$")
	})

	it("does not advertise admin or auth paths", async () => {
		const serialized = JSON.stringify(await robots())
		expect(serialized).not.toContain("admin")
		expect(serialized).not.toContain("auth")
		expect(serialized).not.toContain("login")
	})

	it("names no AI citation bot, so they fall through to the allow-all rule", async () => {
		// The project pages are the apps' main discovery channel, so answer-engine
		// bots are welcome via `*`. A future commit adding a bot-specific rule (even
		// a well-meant `Allow`) would trip this — the fall-through is deliberate, so
		// changing it should be a deliberate, test-breaking act.
		const aiBots = [
			"GPTBot",
			"OAI-SearchBot",
			"ChatGPT-User",
			"ClaudeBot",
			"Claude-User",
			"PerplexityBot",
			"Perplexity-User",
			"Google-Extended",
			"Applebot-Extended",
		]
		const result = await robots()

		for (const bot of aiBots) {
			expect(ruleFor(result.rules, bot)).toBeUndefined()
		}
	})
})

// #endregion

// #region Sitemap

describe("robots — sitemap", () => {
	it("points at the canonical sitemap URL", async () => {
		const result = await robots()
		expect(result.sitemap).toBe(`${BASE}/sitemap.xml`)
	})

	it("uses NEXT_PUBLIC_SITE_URL for the sitemap host", async () => {
		vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example.com")
		const result = await robots()
		expect(result.sitemap).toBe("https://preview.example.com/sitemap.xml")
	})
})

// #endregion
