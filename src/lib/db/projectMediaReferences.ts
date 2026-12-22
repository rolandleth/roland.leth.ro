// The database half of the check every project media delete runs first, the
// counterpart of `postMediaReferences.ts`. Next-free for the same reason:
// `scripts/import-projects.ts` and the admin delete route share it.

import type { PrismaClient } from "@/generated/prisma/client"
import type { NamedElsewhere } from "@/lib/import/postMediaRun"

/** The tables this reads, so a test can pass a stand-in. */
export type ContentSearch = Pick<
	PrismaClient,
	| "post"
	| "guide"
	| "guideTopic"
	| "project"
	| "projectSectionImage"
	| "projectSectionItemImage"
>

/**
 * A `NamedElsewhere` for one project's blobs: which URLs something outside the
 * project names. A post or a guide about an app can embed its screenshots by
 * their Blob URL, and so can another project's image field.
 *
 * Runs on an import or a delete, never on a page view, so scanning the bodies is
 * a small, rare cost. Matches are checked again in memory, as in
 * `namedByOtherPosts`.
 */
export function namedOutsideProject(
	client: ContentSearch,
	slug: string
): NamedElsewhere {
	return async (urls) => {
		if (urls.length === 0) {
			return new Set()
		}

		const isAnyOf = { in: [...urls] }
		const isOtherProject = { project: { slug: { not: slug } } }

		const [posts, guides, topics, projects, sectionImages, itemImages] =
			await Promise.all([
				client.post.findMany({
					where: {
						OR: [
							{ imageUrl: isAnyOf },
							...urls.map((url) => ({ body: { contains: url } })),
						],
					},
					select: { body: true, imageUrl: true },
				}),
				client.guide.findMany({
					where: { OR: urls.map((url) => ({ body: { contains: url } })) },
					select: { body: true },
				}),
				client.guideTopic.findMany({
					where: {
						OR: urls.map((url) => ({ description: { contains: url } })),
					},
					select: { description: true },
				}),
				client.project.findMany({
					where: {
						slug: { not: slug },
						OR: [
							{ icon: isAnyOf },
							{ cardImage: isAnyOf },
							{ ogImage: isAnyOf },
							{ heroImage: isAnyOf },
						],
					},
					select: {
						icon: true,
						cardImage: true,
						ogImage: true,
						heroImage: true,
					},
				}),
				client.projectSectionImage.findMany({
					where: { url: isAnyOf, section: isOtherProject },
					select: { url: true },
				}),
				client.projectSectionItemImage.findMany({
					where: { url: isAnyOf, item: { section: isOtherProject } },
					select: { url: true },
				}),
			])

		const texts = [
			...posts.flatMap((post) => [post.body, post.imageUrl]),
			...guides.map((guide) => guide.body),
			...topics.map((topic) => topic.description),
			...projects.flatMap((project) => Object.values(project)),
			...[...sectionImages, ...itemImages].map((image) => image.url),
		]

		return new Set(
			urls.filter((url) => texts.some((text) => text?.includes(url)))
		)
	}
}
