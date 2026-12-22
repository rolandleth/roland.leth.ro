import { beforeEach, describe, expect, it, vi } from "vitest"
import { getGuideBySlug, getGuideTopicBySlug } from "@/lib/db/guides"
import { getPostBySlug } from "@/lib/db/posts"
import { getProjectBySlug } from "@/lib/db/projects"
import {
	DELETE as deleteTopic,
	PUT as updateTopic,
} from "./guide-topics/[id]/route"
import { DELETE as deleteGuide, PUT as updateGuide } from "./guides/[id]/route"
import { DELETE as deletePost, PUT as updatePost } from "./posts/[id]/route"
import { POST as createPost } from "./posts/route"
import { DELETE as deleteProject } from "./projects/[id]/route"
import { POST as revalidate } from "./revalidate/route"

// The admin routes, the cache helpers and the public lookups run for real here,
// against a cache with Next's stale and expired states and tables that live in
// memory. The routes' own tests check which helper is called; only this file can
// tell whether a removed page is still served afterwards.

type Row = Record<string, unknown>
type Where = Record<string, unknown>

const database = vi.hoisted(() => {
	const rows: Record<string, Row[]> = {
		post: [],
		guide: [],
		guideTopic: [],
		project: [],
	}
	const state = { isDown: false }

	function isMatch(row: Row, where: Where): boolean {
		return Object.entries(where).every(([column, expected]) => {
			if (expected != null && typeof expected === "object") {
				return (expected as { in: unknown[] }).in.includes(row[column])
			}

			return row[column] === expected
		})
	}

	function table(name: string) {
		// Copies, as a real query returns: a cached row must not change when the
		// stored one is updated.
		async function findMany({ where }: { where: Where }): Promise<Row[]> {
			if (state.isDown) {
				throw new Error("db unavailable")
			}

			return rows[name]
				.filter((row) => isMatch(row, where))
				.map((row) => ({ ...row }))
		}

		async function findOne(query: { where: Where }): Promise<Row | null> {
			return (await findMany(query))[0] ?? null
		}

		return {
			findMany,
			findFirst: findOne,
			findUnique: findOne,
			count: async (query: { where: Where }) => (await findMany(query)).length,
			create: async ({ data }: { data: Row }) => {
				const row = { id: 100, ...data }
				rows[name].push(row)

				return { ...row }
			},
			update: async ({ where, data }: { where: Where; data: Row }) => {
				const row = rows[name].find((candidate) => isMatch(candidate, where))
				const changes = Object.entries(data).filter(
					([, value]) => value !== undefined
				)

				return { ...Object.assign(row ?? {}, Object.fromEntries(changes)) }
			},
			updateMany: async () => ({ count: 0 }),
			delete: async ({ where }: { where: Where }) => {
				const index = rows[name].findIndex((row) => isMatch(row, where))

				return rows[name].splice(index, 1)[0]
			},
		}
	}

	const prisma = {
		post: table("post"),
		guide: table("guide"),
		guideTopic: table("guideTopic"),
		project: table("project"),
		$transaction: async (run: (tx: unknown) => Promise<unknown>) => run(prisma),
	}

	return { rows, state, prisma }
})

vi.mock("@/lib/db/db", () => ({
	prisma: database.prisma,
	isPrismaNotFound: () => false,
	isPrismaUniqueConstraint: () => false,
	isPrismaForeignKeyConstraint: () => false,
}))

vi.mock("next/cache", async () => {
	const { nextCacheMemoFactory } = await import("@/test/mocks/nextCache")

	return nextCacheMemoFactory()
})

vi.mock("react", async (importOriginal) => {
	const { reactCachePassthroughFactory } =
		await import("@/test/mocks/nextCache")

	return reactCachePassthroughFactory(importOriginal)
})

vi.mock("@/lib/api/requireAdmin", async () => {
	const { requireAdminMockFactory } = await import("@/test/mocks/requireAdmin")

	return requireAdminMockFactory()
})

vi.mock("@/lib/api/mediaCleanup", () => ({
	cleanUpPostMedia: vi.fn(),
	cleanUpProjectMedia: vi.fn(),
}))

vi.mock("@/lib/db/guideValidation", () => ({
	findSlugOwner: async () => null,
	describeGuideRefProblem: async () => null,
	describeTopicRefProblem: async () => null,
}))

const routeParams = { params: Promise.resolve({ id: "1" }) }

function request(method: string, body?: unknown): Request {
	return new Request("http://localhost/api/admin", {
		method,
		headers: { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	})
}

// The cache outlives a test, so every test seeds a slug of its own.

function seedPost(slug: string): void {
	database.rows.post.push({
		id: 1,
		section: "tech",
		slug,
		title: "Original title",
		body: "Body.",
		description: "Description.",
		datetime: "2024-06-01-1200",
		published: true,
	})
}

function seedGuide(slug: string): void {
	database.rows.guide.push({
		id: 1,
		slug,
		title: "Original title",
		body: "Body.",
		description: "Description.",
		projectSlug: null,
		topicId: 1,
		topic: null,
		sortOrder: 0,
		published: true,
		publishedAt: new Date("2024-06-01T00:00:00.000Z"),
	})
}

function seedTopic(slug: string): void {
	database.rows.guideTopic.push({
		id: 1,
		slug,
		title: "Original title",
		projectSlug: null,
		published: true,
		guides: [],
	})
}

function seedProject(slug: string): void {
	database.rows.project.push({ id: 1, slug, sortOrder: 0, offers: null })
}

beforeEach(() => {
	database.state.isDown = false

	for (const rows of Object.values(database.rows)) {
		rows.length = 0
	}
})

// #region Removed through the admin

describe("a post that is gone stops being served", () => {
	it("after a delete", async () => {
		seedPost("post-deleted")
		expect(await getPostBySlug("tech", "post-deleted")).not.toBeNull()

		await deletePost(request("DELETE"), routeParams)

		expect(await getPostBySlug("tech", "post-deleted")).toBeNull()
	})

	it("after an unpublish", async () => {
		seedPost("post-unpublished")
		expect(await getPostBySlug("tech", "post-unpublished")).not.toBeNull()

		await updatePost(request("PUT", { published: false }), routeParams)

		expect(await getPostBySlug("tech", "post-unpublished")).toBeNull()
	})

	it("at its old URL, after a move to the other section", async () => {
		seedPost("post-moved")
		expect(await getPostBySlug("tech", "post-moved")).not.toBeNull()

		await updatePost(request("PUT", { section: "life" }), routeParams)

		expect(await getPostBySlug("tech", "post-moved")).toBeNull()
		expect(await getPostBySlug("life", "post-moved")).not.toBeNull()
	})
})

describe("a guide that is gone stops being served", () => {
	it("after a delete", async () => {
		seedGuide("guide-deleted")
		expect(await getGuideBySlug("guide-deleted")).not.toBeNull()

		await deleteGuide(request("DELETE"), routeParams)

		expect(await getGuideBySlug("guide-deleted")).toBeNull()
	})

	it("after an unpublish", async () => {
		seedGuide("guide-unpublished")
		expect(await getGuideBySlug("guide-unpublished")).not.toBeNull()

		await updateGuide(request("PUT", { published: false }), routeParams)

		expect(await getGuideBySlug("guide-unpublished")).toBeNull()
	})

	it("at its old URL, after a rename", async () => {
		seedGuide("guide-old")
		expect(await getGuideBySlug("guide-old")).not.toBeNull()

		await updateGuide(request("PUT", { slug: "guide-new" }), routeParams)

		expect(await getGuideBySlug("guide-old")).toBeNull()
		expect(await getGuideBySlug("guide-new")).not.toBeNull()
	})
})

describe("a topic hub that is gone stops being served", () => {
	it("after a delete", async () => {
		seedTopic("topic-deleted")
		expect(await getGuideTopicBySlug("topic-deleted")).not.toBeNull()

		await deleteTopic(request("DELETE"), routeParams)

		expect(await getGuideTopicBySlug("topic-deleted")).toBeNull()
	})

	it("after an unpublish", async () => {
		seedTopic("topic-unpublished")
		expect(await getGuideTopicBySlug("topic-unpublished")).not.toBeNull()

		await updateTopic(request("PUT", { published: false }), routeParams)

		expect(await getGuideTopicBySlug("topic-unpublished")).toBeNull()
	})

	it("at its old URL, after a rename", async () => {
		seedTopic("topic-old")
		expect(await getGuideTopicBySlug("topic-old")).not.toBeNull()

		await updateTopic(request("PUT", { slug: "topic-new" }), routeParams)

		expect(await getGuideTopicBySlug("topic-old")).toBeNull()
		expect(await getGuideTopicBySlug("topic-new")).not.toBeNull()
	})
})

describe("a project that is gone stops being served", () => {
	it("after a delete", async () => {
		seedProject("project-deleted")
		expect(await getProjectBySlug("project-deleted")).not.toBeNull()

		await deleteProject(request("DELETE"), routeParams)

		expect(await getProjectBySlug("project-deleted")).toBeNull()
	})
})

// #endregion

// #region A later save must not bring the page back

// Nobody has visited the removed page yet, so its old copy is still stored. A
// `"max"` bust of its tag at that point would make the copy servable again.
describe("a removed page stays gone when a later save busts its tag", () => {
	it("an unpublished guide, after its topic is saved", async () => {
		seedTopic("topic-of-unpublished-guide")
		seedGuide("guide-before-topic-save")
		expect(await getGuideBySlug("guide-before-topic-save")).not.toBeNull()
		await updateGuide(request("PUT", { published: false }), routeParams)

		await updateTopic(request("PUT", { title: "New title" }), routeParams)

		expect(await getGuideBySlug("guide-before-topic-save")).toBeNull()
	})

	it("an unpublished topic, after a guide in it is saved", async () => {
		seedTopic("topic-before-guide-save")
		seedGuide("guide-of-unpublished-topic")
		expect(await getGuideTopicBySlug("topic-before-guide-save")).not.toBeNull()
		await updateTopic(request("PUT", { published: false }), routeParams)

		await updateGuide(request("PUT", { title: "New title" }), routeParams)

		expect(await getGuideTopicBySlug("topic-before-guide-save")).toBeNull()
	})

	it("a deleted post, after a draft is created at its URL", async () => {
		seedPost("post-recreated")
		expect(await getPostBySlug("tech", "post-recreated")).not.toBeNull()
		await deletePost(request("DELETE"), routeParams)

		const response = await createPost(
			request("POST", {
				title: "Draft",
				body: "Body.",
				section: "tech",
				slug: "post-recreated",
				datetime: "2024-06-01-1200",
				published: false,
			})
		)

		expect(response.status).toBe(201)
		expect(await getPostBySlug("tech", "post-recreated")).toBeNull()
	})
})

// #endregion

// #region The Revalidate panel

// The rows go straight out of the table here, as a script or a console would
// remove them, so the panel is the only thing that clears the cache.
describe("naming a removed page in the Revalidate panel clears it", () => {
	it("for a post", async () => {
		seedPost("post-panel")
		expect(await getPostBySlug("tech", "post-panel")).not.toBeNull()
		database.rows.post.length = 0

		await revalidate(request("POST", { posts: ["tech/post-panel"] }))

		expect(await getPostBySlug("tech", "post-panel")).toBeNull()
	})

	it("for a project", async () => {
		seedProject("project-panel")
		expect(await getProjectBySlug("project-panel")).not.toBeNull()
		database.rows.project.length = 0

		await revalidate(request("POST", { projects: ["project-panel"] }))

		expect(await getProjectBySlug("project-panel")).toBeNull()
	})

	it("for a guide", async () => {
		seedGuide("guide-panel")
		expect(await getGuideBySlug("guide-panel")).not.toBeNull()
		database.rows.guide.length = 0

		await revalidate(request("POST", { guides: ["guide-panel"] }))

		expect(await getGuideBySlug("guide-panel")).toBeNull()
	})

	it("for a topic hub", async () => {
		seedTopic("topic-panel")
		expect(await getGuideTopicBySlug("topic-panel")).not.toBeNull()
		database.rows.guideTopic.length = 0

		await revalidate(request("POST", { guides: ["topic-panel"] }))

		expect(await getGuideTopicBySlug("topic-panel")).toBeNull()
	})

	it("for an unpublished topic hub named together with a guide in it", async () => {
		seedTopic("topic-panel-pair")
		seedGuide("guide-panel-pair")
		expect(await getGuideTopicBySlug("topic-panel-pair")).not.toBeNull()
		database.rows.guideTopic[0].published = false

		await revalidate(
			request("POST", { guides: ["topic-panel-pair", "guide-panel-pair"] })
		)

		expect(await getGuideTopicBySlug("topic-panel-pair")).toBeNull()
	})
})

// #endregion

// #region Ordinary edits

// The reason a save doesn't simply drop every page it touches: the old copy is
// what a visitor gets if the database fails while the page is rebuilt.
describe("an ordinary edit keeps the old copy as a fallback", () => {
	it("serves the new version once the page is rebuilt", async () => {
		seedPost("post-edited")
		await getPostBySlug("tech", "post-edited")

		await updatePost(request("PUT", { title: "New title" }), routeParams)

		expect(await getPostBySlug("tech", "post-edited")).toMatchObject({
			title: "New title",
		})
	})

	it("serves the old version while the database is down, then recovers", async () => {
		seedPost("post-edited-offline")
		await getPostBySlug("tech", "post-edited-offline")
		await updatePost(request("PUT", { title: "New title" }), routeParams)

		database.state.isDown = true

		expect(await getPostBySlug("tech", "post-edited-offline")).toMatchObject({
			title: "Original title",
		})

		database.state.isDown = false

		expect(await getPostBySlug("tech", "post-edited-offline")).toMatchObject({
			title: "New title",
		})
	})
})

// #endregion
