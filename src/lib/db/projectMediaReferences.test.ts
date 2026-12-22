import { describe, expect, it, vi } from "vitest"
import {
	type ContentSearch,
	namedOutsideProject,
} from "./projectMediaReferences"

const ICON = "https://store/projects/reckon/aaaa-icon.png"
const SHOT = "https://store/projects/reckon/bbbb-shot.png"

type Table = keyof ContentSearch

/** A database where each table answers with the given rows, whatever it's asked. */
function databaseWith(rows: Partial<Record<Table, unknown[]>> = {}) {
	const table = (name: Table) => ({
		findMany: vi.fn(async () => rows[name] ?? []),
	})
	const tables = {
		post: table("post"),
		guide: table("guide"),
		guideTopic: table("guideTopic"),
		project: table("project"),
		projectSectionImage: table("projectSectionImage"),
		projectSectionItemImage: table("projectSectionItemImage"),
	}

	return { client: tables as unknown as ContentSearch, tables }
}

describe("namedOutsideProject", () => {
	it.each<[string, Partial<Record<Table, unknown[]>>]>([
		["a post's body", { post: [{ body: `![Shot](${SHOT})`, imageUrl: null }] }],
		["a post's image", { post: [{ body: "Text.", imageUrl: SHOT }] }],
		["a guide's body", { guide: [{ body: `![Shot](${SHOT})` }] }],
		["a topic hub's body", { guideTopic: [{ description: `![](${SHOT})` }] }],
		["another project's icon", { project: [{ icon: SHOT, ogImage: null }] }],
		["another project's section", { projectSectionImage: [{ url: SHOT }] }],
		["another project's step", { projectSectionItemImage: [{ url: SHOT }] }],
	])("finds a URL named by %s, and only that one", async (_place, rows) => {
		const { client } = databaseWith(rows)

		const named = await namedOutsideProject(client, "reckon")([ICON, SHOT])

		expect([...named]).toEqual([SHOT])
	})

	it("leaves the project itself out", async () => {
		const { client, tables } = databaseWith()

		await namedOutsideProject(client, "reckon")([ICON])

		const other = { project: { slug: { not: "reckon" } } }
		expect(tables.project.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({ slug: { not: "reckon" } }),
			})
		)
		expect(tables.projectSectionImage.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({ section: other }),
			})
		)
		expect(tables.projectSectionItemImage.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({ item: { section: other } }),
			})
		)
	})

	it("doesn't query for no URLs", async () => {
		const { client, tables } = databaseWith()

		expect((await namedOutsideProject(client, "reckon")([])).size).toBe(0)
		expect(tables.post.findMany).not.toHaveBeenCalled()
	})

	it("lets a query failure propagate, so the caller deletes nothing", async () => {
		const { client, tables } = databaseWith()
		tables.guide.findMany.mockRejectedValue(new Error("db down"))

		await expect(namedOutsideProject(client, "reckon")([ICON])).rejects.toThrow(
			"db down"
		)
	})
})
