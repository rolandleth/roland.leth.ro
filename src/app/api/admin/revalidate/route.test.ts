import { beforeEach, describe, expect, it, vi } from "vitest"
import { prisma } from "@/lib/db/db"
import { revalidateGuideSlugs } from "@/lib/db/guideRevalidation"
import { revalidateAllGuides } from "@/lib/db/guides"
import { expirePost, revalidateAllPosts } from "@/lib/db/posts"
import { expireProject, revalidateAllProjects } from "@/lib/db/projects"
import { POST } from "./route"

vi.mock("@/lib/api/requireAdmin", async () => {
	const { requireAdminMockFactory } = await import("@/test/mocks/requireAdmin")

	return requireAdminMockFactory()
})

vi.mock("@/lib/db/db", () => ({
	prisma: {
		post: { findMany: vi.fn() },
		project: { findMany: vi.fn() },
		guideTopic: { findMany: vi.fn() },
	},
}))
vi.mock("@/lib/db/posts", () => ({
	expirePost: vi.fn(),
	revalidateAllPosts: vi.fn(),
}))
vi.mock("@/lib/db/projects", () => ({
	expireProject: vi.fn(),
	revalidateAllProjects: vi.fn(),
}))
vi.mock("@/lib/db/guides", () => ({
	revalidateAllGuides: vi.fn(),
}))
vi.mock("@/lib/db/guideRevalidation", () => ({
	revalidateGuideSlugs: vi.fn(async () => []),
}))

function post(body: unknown): Promise<Response> {
	return POST(
		new Request("http://localhost/api/admin/revalidate", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		})
	)
}

beforeEach(() => {
	vi.clearAllMocks()
	// The rows the entries above name, so nothing is unknown by default.
	vi.mocked(prisma.post.findMany).mockResolvedValue([
		{ section: "tech", slug: "ok" },
	] as never)
	vi.mocked(prisma.project.findMany).mockResolvedValue([
		{ slug: "capsule" },
	] as never)
	vi.mocked(prisma.guideTopic.findMany).mockResolvedValue([])
})

describe("POST /api/admin/revalidate", () => {
	it('busts every post detail page for `posts: "all"`', async () => {
		const response = await post({ posts: "all" })

		expect(response.status).toBe(200)
		expect(vi.mocked(revalidateAllPosts)).toHaveBeenCalledTimes(1)
		expect(vi.mocked(expirePost)).not.toHaveBeenCalled()
	})

	it("drops only the named posts, parsed as section/slug", async () => {
		await post({ posts: ["tech/foo", "life/bar"] })

		expect(vi.mocked(expirePost)).toHaveBeenCalledWith({
			section: "tech",
			slug: "foo",
		})
		expect(vi.mocked(expirePost)).toHaveBeenCalledWith({
			section: "life",
			slug: "bar",
		})
		expect(vi.mocked(expirePost)).toHaveBeenCalledTimes(2)
		expect(vi.mocked(revalidateAllPosts)).not.toHaveBeenCalled()
	})

	it("skips post entries whose section is unknown and reports them", async () => {
		const response = await post({ posts: ["garbage/foo", "tech/ok"] })

		expect(vi.mocked(expirePost)).toHaveBeenCalledTimes(1)
		expect(vi.mocked(expirePost)).toHaveBeenCalledWith({
			section: "tech",
			slug: "ok",
		})
		expect(await response.json()).toEqual({
			ok: true,
			applied: { posts: ["tech/ok"] },
			skipped: {
				posts: {
					entries: ["garbage/foo"],
					reason: "post entries must be section/slug",
				},
			},
			unmatched: {},
			errors: {},
		})
	})

	it("skips post entries that are not exactly section/slug", async () => {
		const response = await post({
			posts: ["bare-slug", "blog/tech/nested", "tech/", "tech/ok"],
		})

		expect(vi.mocked(expirePost)).toHaveBeenCalledTimes(1)
		expect(vi.mocked(expirePost)).toHaveBeenCalledWith({
			section: "tech",
			slug: "ok",
		})

		const body = await response.json()
		expect(body.skipped.posts.entries).toEqual([
			"bare-slug",
			"blog/tech/nested",
			"tech/",
		])
		expect(body.skipped.posts.reason).toBe("post entries must be section/slug")
	})

	it("omits `skipped` keys for batches with nothing dropped", async () => {
		const response = await post({ posts: ["tech/ok"], projects: ["capsule"] })

		expect(await response.json()).toEqual({
			ok: true,
			applied: { posts: ["tech/ok"], projects: ["capsule"] },
			skipped: {},
			unmatched: {},
			errors: {},
		})
	})

	it('busts every project for `projects: "all"`', async () => {
		await post({ projects: "all" })

		expect(vi.mocked(revalidateAllProjects)).toHaveBeenCalledTimes(1)
		expect(vi.mocked(expireProject)).not.toHaveBeenCalled()
	})

	it("drops only the named projects", async () => {
		await post({ projects: ["capsule", "logbook"] })

		expect(vi.mocked(expireProject)).toHaveBeenCalledWith("capsule")
		expect(vi.mocked(expireProject)).toHaveBeenCalledWith("logbook")
		expect(vi.mocked(expireProject)).toHaveBeenCalledTimes(2)
	})

	it('busts every guide and topic page for `guides: "all"`', async () => {
		const response = await post({ guides: "all" })

		expect(vi.mocked(revalidateAllGuides)).toHaveBeenCalledTimes(1)
		expect(vi.mocked(revalidateGuideSlugs)).not.toHaveBeenCalled()
		expect(await response.json()).toEqual({
			ok: true,
			applied: { guides: "all" },
			skipped: {},
			unmatched: {},
			errors: {},
		})
	})

	it("delegates named guide slugs to revalidateGuideSlugs (detail + parent hub)", async () => {
		await post({ guides: ["decision-journal", "making-better-decisions"] })

		expect(vi.mocked(revalidateGuideSlugs)).toHaveBeenCalledWith([
			"decision-journal",
			"making-better-decisions",
		])
		expect(vi.mocked(revalidateAllGuides)).not.toHaveBeenCalled()
	})

	it("drops entries no row has, and names them", async () => {
		// A deleted page is cleared by naming it, and a typo looks the same.
		vi.mocked(prisma.post.findMany).mockResolvedValue([
			{ section: "life", slug: "gone" },
		] as never)
		vi.mocked(prisma.project.findMany).mockResolvedValue([
			{ slug: "capsule" },
		] as never)
		vi.mocked(revalidateGuideSlugs).mockResolvedValueOnce(["a-guide"])
		vi.mocked(prisma.guideTopic.findMany).mockResolvedValue([
			{ slug: "a-hub" },
		] as never)

		const response = await post({
			posts: ["tech/gone"],
			projects: ["capsule", "capsul"],
			guides: ["a-guide", "a-hub", "a-tpyo"],
		})
		const body = await response.json()

		expect(expirePost).toHaveBeenCalledWith({ section: "tech", slug: "gone" })
		expect(expireProject).toHaveBeenCalledWith("capsul")
		expect(body.ok).toBe(true)
		expect(body.unmatched).toEqual({
			posts: ["tech/gone"],
			projects: ["capsul"],
			guides: ["a-tpyo"],
		})
	})

	it("still reports the busts when the check for unknown entries fails", async () => {
		vi.mocked(prisma.project.findMany).mockRejectedValue(new Error("db down"))

		const response = await post({ projects: ["capsule"] })

		expect(response.status).toBe(200)
		expect(await response.json()).toMatchObject({
			applied: { projects: ["capsule"] },
			unmatched: {},
		})
	})

	it("400s when neither field is provided", async () => {
		const response = await post({})

		expect(response.status).toBe(400)
	})

	it("isolates a failing resource: reports it in `errors`, keeps the rest, 207s", async () => {
		vi.mocked(expireProject).mockImplementationOnce(() => {
			throw new Error("revalidateTag unavailable")
		})

		const response = await post({
			posts: ["tech/ok"],
			projects: ["capsule"],
		})

		expect(response.status).toBe(207)
		const body = await response.json()
		expect(body.ok).toBe(false)
		// The bucket that succeeded is still reported — a retry would double-bust it.
		expect(body.applied).toEqual({ posts: ["tech/ok"] })
		expect(body.errors).toEqual({ projects: "revalidation failed" })
		expect(vi.mocked(expirePost)).toHaveBeenCalledWith({
			section: "tech",
			slug: "ok",
		})
	})

	it("surfaces a guide-batch failure without discarding earlier successes", async () => {
		vi.mocked(revalidateGuideSlugs).mockRejectedValueOnce(
			new Error("db unavailable")
		)

		const response = await post({
			posts: "all",
			guides: ["decision-journal"],
		})

		expect(response.status).toBe(207)
		const body = await response.json()
		expect(body.applied).toEqual({ posts: "all" })
		expect(body.errors).toEqual({ guides: "revalidation failed" })
	})
})
