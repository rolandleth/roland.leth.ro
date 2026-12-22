import { revalidateTag, unstable_cache } from "next/cache"
import { cache } from "react"
import { Prisma } from "@/generated/prisma/client"
import {
	PlatformBucket,
	PlatformTag,
	ProjectPageLayout,
	ProjectProminence,
	ProjectSectionKind,
	ProjectSectionLayout,
	ProjectStatus,
} from "@/generated/prisma/enums"
import {
	hexColor,
	paletteThemeSchema,
	projectOfferSchema,
	projectOffersSchema,
	projectPaletteSchema,
	projectPlanSchema,
	projectPlansSchema,
} from "@/lib/api/schemas"
import { createBoundedWrapperCache } from "@/lib/db/boundedCache"
import {
	detailRevalidationProfile,
	wrapNullableDetail,
} from "@/lib/db/cacheMiss"
import { prisma } from "@/lib/db/db"
import { blankToNull } from "@/lib/utils/format"
import { PAGE_SIZE } from "@/lib/utils/pagination"
import { discontinuedLast } from "@/lib/utils/projectStatus"
import type { z } from "zod"

export interface ProjectListItem {
	id: number
	name: string
	slug: string
	bucket: PlatformBucket
	platformTags: PlatformTag[]
	prominence: ProjectProminence
	status: ProjectStatus
	sortOrder: number
	icon: string | null
}

export interface ProjectGalleryItem extends ProjectListItem {
	summary: string
	/**
	 * Resolved card image for list/gallery surfaces: `cardImage ?? ogImage ??
	 * heroImage ?? first section image` (see `resolveCardImage`). Computed by
	 * `toGalleryItem` so every gallery surface shares one precedence rule. The
	 * raw image columns stay on `ProjectDetail` for the detail page.
	 */
	featuredImage: string | null
	accentColor: string | null
	role: string | null
	isOwnApp: boolean
	/**
	 * The product page's hero image, resolved the same way (`resolveHeroImage`):
	 * an own app's gallery tile shows the picture its page leads with.
	 */
	productHeroImage: string | null
	heroImageAlt: string | null
	heroEyebrow: string | null
	palette: ProjectPalette | null
	links: { id: number; label: string; url: string }[]
}

/**
 * Render-only pricing shape stored in the `offers` Json column and consumed by
 * the `SoftwareApplication` JSON-LD and the product page. The schema's own
 * type, so the two can't drift; `getProjectBySlug` parses the column with it.
 * See `projectOfferSchema` for each field.
 */
export type ProjectOffer = z.infer<typeof projectOfferSchema>

/**
 * One plan card on the own-app product page, stored in the `plans` Json column.
 * The schema's own type, parsed on read like `offers`.
 *
 * Type aliases, not interfaces, here and in the two palette types below: these
 * are written back into Json columns (`toProductPageCreate`), and only a type
 * alias satisfies Prisma's index-signature `InputJsonObject`.
 */
export type ProjectPlan = z.infer<typeof projectPlanSchema>

/** One theme's band and small-text colours: `paletteThemeSchema`'s type. */
export type ProjectPaletteTheme = z.infer<typeof paletteThemeSchema>

/** The `palette` Json column: `projectPaletteSchema`'s type. */
export type ProjectPalette = z.infer<typeof projectPaletteSchema>

export interface ProjectDetail {
	id: number
	name: string
	slug: string
	summary: string
	metaTitle: string | null
	keywords: string[]
	offers: ProjectOffer[] | null
	applicationCategory: string | null
	icon: string | null
	cardImage: string | null
	ogImage: string | null
	heroImage: string | null
	bucket: PlatformBucket
	platformTags: PlatformTag[]
	role: string | null
	accentColor: string | null
	prominence: ProjectProminence
	pageLayout: ProjectPageLayout
	status: ProjectStatus
	isOwnApp: boolean
	metaDescription: string | null
	heroEyebrow: string | null
	heroHeadline: string | null
	heroImageAlt: string | null
	storeNote: string | null
	closingHeadline: string | null
	closingBody: string | null
	disclaimer: string | null
	plans: ProjectPlan[] | null
	palette: ProjectPalette | null
	date: string | null
	sortOrder: number
	createdAt: Date
	updatedAt: Date
	sections: {
		id: number
		projectId: number
		title: string
		description: string
		sortOrder: number
		kind: ProjectSectionKind
		layout: ProjectSectionLayout | null
		images: {
			id: number
			sectionId: number
			url: string
			caption: string | null
			alt: string | null
			sortOrder: number
		}[]
		items: {
			id: number
			sectionId: number
			title: string
			description: string
			sortOrder: number
			images: {
				id: number
				itemId: number
				url: string
				caption: string | null
				alt: string | null
				sortOrder: number
			}[]
		}[]
	}[]
	links: {
		id: number
		projectId: number
		label: string
		url: string
		sortOrder: number
	}[]
	faqs: {
		id: number
		projectId: number
		question: string
		answer: string
		sortOrder: number
	}[]
}

const gallerySelect = {
	id: true,
	name: true,
	slug: true,
	summary: true,
	bucket: true,
	platformTags: true,
	role: true,
	accentColor: true,
	prominence: true,
	status: true,
	isOwnApp: true,
	sortOrder: true,
	icon: true,
	cardImage: true,
	ogImage: true,
	heroImage: true,
	heroImageAlt: true,
	heroEyebrow: true,
	palette: true,
	// The store buttons on an own app's gallery tile.
	links: {
		orderBy: { sortOrder: "asc" as const },
		select: { id: true, label: true, url: true },
	},
	// Only the first image of each section (in sortOrder) — enough to resolve the
	// `firstImage` fallback in `resolveCardImage` without loading entire galleries.
	sections: {
		orderBy: { sortOrder: "asc" as const },
		select: {
			images: {
				orderBy: { sortOrder: "asc" as const },
				take: 1,
				select: { url: true },
			},
		},
	},
} as const

/** Raw row shape returned by a `gallerySelect` query, before resolution. */
type GalleryRow = Prisma.ProjectGetPayload<{ select: typeof gallerySelect }>

/**
 * First image of the first section that has one, in document order. Each
 * section contributes at most its first image (the gallery query takes 1;
 * detail rows are full but we only read the head), so empty leading sections
 * contribute nothing. `sections` must be ordered (sortOrder) for this to be
 * meaningful.
 */
function firstSectionImage(
	sections: { images: { url: string }[] }[]
): string | undefined {
	return sections.flatMap((section) => section.images)[0]?.url
}

/**
 * First non-blank candidate in precedence order, or `null` when every column is
 * empty.
 *
 * A plain `??` chain can't do this: the columns are typed `string | null`, and
 * `"" ?? next` is `""`, so one blank column would short-circuit past every
 * weaker stand-in and hand back an empty URL as though it were an image. The
 * write-path schemas reject `""`, but nothing between the column and the
 * `<img>`/`og:image` re-checks it.
 */
function firstImage(candidates: (string | null | undefined)[]): string | null {
	for (const candidate of candidates) {
		const image = blankToNull(candidate)

		if (image !== null) {
			return image
		}
	}

	return null
}

/**
 * The list/gallery card image: `cardImage ?? ogImage ?? heroImage ?? first
 * section image`. The dedicated card image wins; the OG image and hero are
 * progressively weaker stand-ins before the first screenshot.
 */
export function resolveCardImage(project: {
	cardImage: string | null
	ogImage: string | null
	heroImage: string | null
	sections: { images: { url: string }[] }[]
}): string | null {
	return firstImage([
		project.cardImage,
		project.ogImage,
		project.heroImage,
		firstSectionImage(project.sections),
	])
}

/**
 * The social/OG meta image: `ogImage ?? cardImage ?? heroImage ?? first section
 * image`. Mirrors `resolveCardImage` but prefers the purpose-built OG asset —
 * a 1200×630 social card and a small gallery tile aren't always the same image.
 */
export function resolveOgImage(project: {
	ogImage: string | null
	cardImage: string | null
	heroImage: string | null
	sections: { images: { url: string }[] }[]
}): string | null {
	return firstImage([
		project.ogImage,
		project.cardImage,
		project.heroImage,
		firstSectionImage(project.sections),
	])
}

/**
 * The image beside the own-app product page's hero: `heroImage`, else the card
 * image, else the OG image. A card or OG asset is a landscape showcase made
 * for the project (Reckon's and Continuum's are hero compositions), which suits
 * the slot; a section screenshot doesn't, and would repeat lower on the page.
 */
export function resolveHeroImage(project: {
	heroImage: string | null
	cardImage: string | null
	ogImage: string | null
}): string | null {
	return firstImage([project.heroImage, project.cardImage, project.ogImage])
}

/**
 * A stored column parsed with the schema its write paths use: the value, or
 * null when the column is empty or the stored value fails the schema. For the
 * Json columns, which Prisma hands back untyped, and for `accentColor`.
 *
 * Every write path validates (`POST`/`PUT /api/admin/projects`, and
 * `scripts/import-projects.ts` through `projectCreateSchema`), so a failure
 * means a row written around them: raw SQL, a hand edit. Dropping the field
 * beats trusting it. `palette` and `accentColor` go into a `<style>` block,
 * where an unchecked string is CSS injection; `offers` reach the JSON-LD and
 * `formatPrice`, which throws on a malformed currency and takes the page
 * down. The warning names the row and the failing paths, never the values.
 */
function parseStoredColumn<T>(
	schema: z.ZodType<T>,
	value: Prisma.JsonValue,
	column: string,
	slug: string
): T | null {
	if (value == null) {
		return null
	}

	const result = schema.safeParse(value)

	if (result.success) {
		return result.data
	}

	// One path per field: a value can fail several rules (a hex colour fails
	// both the pattern and the length check).
	const paths = new Set(
		result.error.issues.map((issue) => issue.path.join("."))
	)

	// eslint-disable-next-line no-console
	console.warn(`[db:projects] stored ${column} failed the schema, left out`, {
		slug,
		paths: [...paths],
	})

	return null
}

/**
 * Resolves a raw gallery row into a `ProjectGalleryItem`, collapsing the card
 * image precedence into a single `featuredImage`, and the hero's into
 * `productHeroImage`, and dropping the raw image columns the list surfaces
 * don't render. The `palette` and `accentColor` are parsed as
 * `getProjectBySlug` parses them, for the same reason: the tile writes them
 * into a `<style>` block.
 */
function toGalleryItem({
	cardImage,
	ogImage,
	heroImage,
	sections,
	palette,
	accentColor,
	...rest
}: GalleryRow): ProjectGalleryItem {
	return {
		...rest,
		featuredImage: resolveCardImage({
			cardImage,
			ogImage,
			heroImage,
			sections,
		}),
		productHeroImage: resolveHeroImage({ heroImage, cardImage, ogImage }),
		accentColor: parseStoredColumn(
			hexColor,
			accentColor,
			"accentColor",
			rest.slug
		),
		palette: parseStoredColumn(
			projectPaletteSchema,
			palette,
			"palette",
			rest.slug
		),
	}
}

/**
 * The gallery cache key's shape part. `unstable_cache` keys on its callback's
 * source and the key parts, and the callback names `gallerySelect` rather than
 * spelling it out, so a change to the select would otherwise keep the key and
 * serve rows from older code to newer code that expects more (the crash
 * `wrapNullableDetail`'s `shape` prevents on the detail pages). A change to
 * `toGalleryItem` that changes the item's fields must change this too.
 */
const GALLERY_SHAPE = JSON.stringify(gallerySelect)

/**
 * Aggregate tag on the projects gallery/slug-list caches, busted by any project
 * mutation. Single-sourced so the cache-side tag and the revalidation-side bust
 * can't drift.
 */
const PROJECTS_TAG = "projects"

/**
 * Cached fetcher for the public projects gallery (discontinued projects sorted
 * last). Tagged with `projects` so any project mutation busts this cache.
 *
 * The discontinued ones move in code (`discontinuedLast`), not in the query:
 * ordering by `status` would also move the coming-soon ones, whose place
 * `sortOrder` decides, as for a live project.
 */
const projectsGalleryCache = unstable_cache(
	async () =>
		discontinuedLast(
			(
				await prisma.project.findMany({
					select: gallerySelect,
					orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
				})
			).map(toGalleryItem)
		),
	["projects-gallery", GALLERY_SHAPE],
	{ tags: [PROJECTS_TAG] }
)

/**
 * Public-gallery fetcher: cached, with discontinued projects sorted last.
 * Use this on every public surface that lists projects.
 */
export async function getProjectsGalleryCached(): Promise<
	ProjectGalleryItem[]
> {
	return projectsGalleryCache()
}

/**
 * Admin fetcher: uncached so edits surface immediately, and ordered by
 * `sortOrder` then `name` only — discontinued projects stay in their authored
 * slot rather than being pushed to the end.
 */
export async function getProjectsForAdmin(): Promise<ProjectGalleryItem[]> {
	const projects = await prisma.project.findMany({
		select: gallerySelect,
		orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
	})

	return projects.map(toGalleryItem)
}

/**
 * Cached list of every project's slug + `updatedAt` for the sitemap.
 * Tagged `projects` so any project mutation busts it alongside the gallery cache.
 */
export const getAllProjectSlugs = unstable_cache(
	async () =>
		prisma.project.findMany({
			select: { slug: true, updatedAt: true },
			orderBy: { sortOrder: "asc" },
		}),
	["all-project-slugs"],
	{ tags: [PROJECTS_TAG] }
)

/**
 * Returns all projects ordered by sortOrder ascending then name, discontinued
 * ones last (`discontinuedLast`, as in the gallery).
 */
export async function getAllProjects(): Promise<ProjectListItem[]> {
	return discontinuedLast(
		await prisma.project.findMany({
			select: {
				id: true,
				name: true,
				slug: true,
				bucket: true,
				platformTags: true,
				prominence: true,
				status: true,
				sortOrder: true,
				icon: true,
			},
			orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
		})
	)
}

// `toSectionCreate` / `toLinkCreate` live in the Next-free `projectMappers`
// module so the import script can reuse them; re-exported here to keep the
// established `@/lib/db/projects` import surface stable for existing callers.
export {
	toFaqCreate,
	toJsonColumnUpdate,
	toLinkCreate,
	toProductPageCreate,
	toSectionCreate,
	type ProductPageInput,
	type ProjectFaqInput,
	type ProjectLinkInput,
	type ProjectSectionInput,
} from "./projectMappers"

/**
 * Prisma `include` clause for fetching sections (with their images, and their
 * items with theirs), links and FAQs, each ordered by sortOrder.
 */
export const projectInclude = {
	sections: {
		orderBy: { sortOrder: "asc" as const },
		include: {
			images: { orderBy: { sortOrder: "asc" as const } },
			items: {
				orderBy: { sortOrder: "asc" as const },
				include: { images: { orderBy: { sortOrder: "asc" as const } } },
			},
		},
	},
	links: { orderBy: { sortOrder: "asc" as const } },
	faqs: { orderBy: { sortOrder: "asc" as const } },
} as const

/**
 * Single source for the per-project detail tag, shared by the `unstable_cache`
 * wrapper below and the revalidation helpers at the bottom of this file. If the
 * two ever drift, targeted busts stop reaching existing entries and a stale
 * page (or stale 404) survives every per-project revalidation — the failure
 * class behind the 2026-07 stale-404 incident.
 */
function projectTag(slug: string): string {
	return `project-${slug}`
}

/** Rides on every project detail wrapper; busted only by `revalidateAllProjects`. */
const PROJECT_PAGES_TAG = "project-pages"

/**
 * What decides the cached project row's fields (see `wrapNullableDetail`): the
 * query has no `select`, so every column of every model it reads, plus the
 * include that joins them. A schema change moves the cache key by itself, at
 * the cost of one cold fetch per project.
 */
const PROJECT_DETAIL_SHAPE = [
	Object.values(Prisma.ProjectScalarFieldEnum),
	Object.values(Prisma.ProjectSectionScalarFieldEnum),
	Object.values(Prisma.ProjectSectionImageScalarFieldEnum),
	Object.values(Prisma.ProjectSectionItemScalarFieldEnum),
	Object.values(Prisma.ProjectSectionItemImageScalarFieldEnum),
	Object.values(Prisma.ProjectLinkScalarFieldEnum),
	Object.values(Prisma.ProjectFaqScalarFieldEnum),
	projectInclude,
]

// One cache wrapper per slug, built lazily on first access and reused for every
// subsequent call. Preserves the per-project tag used by targeted revalidation
// while avoiding the "new wrapper per call" cost and the revalidation log
// noise that causes. Capped via `createBoundedWrapperCache` so 404 probes
// (arbitrary slugs) can't grow the map unbounded.
const projectBySlugWrappers =
	createBoundedWrapperCache<() => Promise<ProjectDetail>>()

/** Returns a project with its sections (and section images) and links, or null if not found. */
export function getProjectBySlug(slug: string): Promise<ProjectDetail | null> {
	return wrapNullableDetail(
		projectBySlugWrappers,
		slug,
		async () => {
			const row = await prisma.project.findUnique({
				where: { slug },
				include: projectInclude,
			})

			if (row == null) {
				return null
			}

			// Parse the untyped Json columns and the accent once, inside the
			// cache, so every consumer gets the schema's shape with nothing left
			// to re-check: `buildOfferNode` reads `price` as a decimal string,
			// `formatPrice` needs a well-formed currency, and the page styles
			// write the palette and the accent into CSS. See `parseStoredColumn`
			// for what a failure does.
			return {
				...row,
				accentColor: parseStoredColumn(
					hexColor,
					row.accentColor,
					"accentColor",
					slug
				),
				offers: parseStoredColumn(
					projectOffersSchema,
					row.offers,
					"offers",
					slug
				),
				plans: parseStoredColumn(projectPlansSchema, row.plans, "plans", slug),
				palette: parseStoredColumn(
					projectPaletteSchema,
					row.palette,
					"palette",
					slug
				),
			}
		},
		[projectTag(slug)],
		[projectTag(slug), PROJECT_PAGES_TAG],
		PROJECT_DETAIL_SHAPE
	)
}

/**
 * Request-scoped dedupe around `getProjectBySlug` so `generateMetadata` and
 * the page body share one fetch per render.
 */
export const loadProject = cache(async (slug: string) => getProjectBySlug(slug))

/**
 * Request-scoped dedupe for the admin edit page: both `generateMetadata` and
 * the page body fetch the same row, so React's `cache` collapses them into
 * one DB hit per request. Looked up by numeric id, unlike the public loader.
 */
export const loadProjectForAdmin = cache(async (id: number) =>
	prisma.project.findUnique({ where: { id }, include: projectInclude })
)

export interface AdminProjectListResult {
	projects: ProjectGalleryItem[]
	totalCount: number
	totalPages: number
}

/**
 * Fetches projects for the admin dashboard in the same shape as the public gallery,
 * but without cache or discontinued-last ordering so edits surface immediately.
 * When `query` is non-empty, matches `name` case-insensitively and paginates at
 * `PAGE_SIZE`. When not searching, returns everything (the grouped view
 * shows the full list) and reports `totalPages: 1` so callers can treat it
 * uniformly.
 */
export async function listProjectsForAdmin({
	query,
	page,
}: {
	query?: string
	page: number
}): Promise<AdminProjectListResult> {
	const term = query?.trim() ?? ""
	const isSearching = term.length > 0

	if (!isSearching) {
		const projects = await getProjectsForAdmin()

		return { projects, totalCount: projects.length, totalPages: 1 }
	}

	const where = { name: { contains: term, mode: "insensitive" as const } }

	const [projects, totalCount] = await Promise.all([
		prisma.project.findMany({
			where,
			select: gallerySelect,
			orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
			skip: (page - 1) * PAGE_SIZE,
			take: PAGE_SIZE,
		}),
		prisma.project.count({ where }),
	])

	return {
		projects: projects.map(toGalleryItem),
		totalCount,
		totalPages: Math.ceil(totalCount / PAGE_SIZE),
	}
}

/**
 * Detail row as returned by `loadProjectForAdmin`: `projectInclude` expands sections
 * (with images) and links, which is what the edit form consumes.
 */
export type AdminProjectDetail = NonNullable<
	Awaited<ReturnType<typeof loadProjectForAdmin>>
>

/**
 * Normalizes a DB project row into the shape `ProjectForm` expects.
 * Specifically, image captions are nullable in the DB but the form treats
 * them as plain strings, so null is coerced to "". A text section stored before
 * layouts existed gets the stacked one, which is how the page renders it: the
 * update schema refuses a text section with none.
 */
export function toProjectFormInitialData(project: AdminProjectDetail) {
	return {
		...project,
		sections: project.sections.map((section) => ({
			...section,
			layout:
				section.kind === ProjectSectionKind.text
					? (section.layout ?? ProjectSectionLayout.stacked)
					: section.layout,
			images: section.images.map((image) => ({
				...image,
				caption: image.caption ?? "",
				alt: image.alt ?? "",
			})),
		})),
	}
}

/**
 * Invalidates one project's detail page (`project-${slug}`) plus the gallery,
 * `llms.txt`, and sitemap (`projects`). A project's slug never changes after
 * creation, so one call per write covers it. Does NOT touch other project
 * detail pages — those carry the separate `project-pages` tag, busted only by
 * `revalidateAllProjects`.
 */
export function revalidateProject(slug: string): void {
	revalidateTag(PROJECTS_TAG, "max")
	revalidateTag(projectTag(slug), detailRevalidationProfile(true))
}

/**
 * Drops one project's detail page at once, plus the gallery, `llms.txt`, and
 * sitemap: for a deleted project and one named in the Revalidate panel. On a
 * page that still exists, the next visit waits for the rebuild and has no old
 * copy to fall back on. A project has no published flag, so a save always goes
 * through `revalidateProject`.
 */
export function expireProject(slug: string): void {
	revalidateTag(PROJECTS_TAG, "max")
	revalidateTag(projectTag(slug), detailRevalidationProfile(false))
}

/**
 * Invalidates every project cache in one shot: every detail page (via the
 * shared `project-pages` tag, which only this path busts) plus the gallery,
 * `llms.txt`, and sitemap (`projects`). Used by the admin revalidate endpoint's
 * "all projects" action after script imports, which write via Prisma directly
 * and can't bust tags themselves.
 */
export function revalidateAllProjects(): void {
	revalidateTag(PROJECT_PAGES_TAG, "max")
	revalidateTag(PROJECTS_TAG, "max")
}
