import { NextResponse } from "next/server"
import { Prisma } from "@/generated/prisma/client"
import {
	handlePrismaError,
	parseIdParam,
	parseJsonBody,
	respondInternalError,
} from "@/lib/api/apiErrors"
import { auditLog } from "@/lib/api/auditLog"
import { cleanUpPostMedia } from "@/lib/api/mediaCleanup"
import { requireAdmin } from "@/lib/api/requireAdmin"
import { postUpdateSchema } from "@/lib/api/schemas"
import { descriptionForUpdate } from "@/lib/content/postDescription"
import { isPrismaUniqueConstraint, prisma } from "@/lib/db/db"
import { expirePost, revalidatePost } from "@/lib/db/posts"
import { calculateReadingTime } from "@/lib/utils/format"

export async function GET(
	request: Request,
	{ params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
	const unauthorized = await requireAdmin(request, "[api:admin:posts:GET]")

	if (unauthorized) {
		return unauthorized
	}

	const idResult = await parseIdParam(params)

	if (idResult instanceof NextResponse) {
		return idResult
	}

	const { id } = idResult

	try {
		const post = await prisma.post.findUnique({ where: { id } })

		if (!post) {
			return NextResponse.json({ error: "Not found" }, { status: 404 })
		}

		return NextResponse.json(post)
	} catch (error) {
		return respondInternalError("[api:admin:posts:GET]", error)
	}
}

export async function PUT(
	request: Request,
	{ params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
	const unauthorized = await requireAdmin(request, "[api:admin:posts:PUT]")

	if (unauthorized) {
		return unauthorized
	}

	const idResult = await parseIdParam(params)

	if (idResult instanceof NextResponse) {
		return idResult
	}

	const { id } = idResult

	const parsed = await parseJsonBody(
		request,
		postUpdateSchema,
		"[api:admin:posts:PUT]"
	)

	if (parsed instanceof NextResponse) {
		return parsed
	}

	const {
		title,
		body: postBody,
		description: incomingDescription,
		...rest
	} = parsed
	// Prisma treats `undefined` as "skip this column" and `null` as "set null",
	// so the validated payload flows straight in. `title`/`body`/`description` are
	// folded back with their derived columns (`readingTime`, auto-derived
	// description) only when they were set or when `descriptionForUpdate` requires a re-derive.
	// Matches the shape in `src/app/api/admin/projects/[id]/route.ts`.
	type PostUpdatePayload = typeof rest & {
		title?: string
		body?: string
		description?: string
		readingTime?: string
	}
	const data: PostUpdatePayload = { ...rest }

	// The slug is deliberately NOT re-derived from the title. It's the post's
	// permanent public identity: derived from the title once at creation, then
	// frozen. A title edit used to move it, which silently moved the URL of an
	// indexed post — the exact failure `postImport.ts` avoids by treating the
	// file's `slug:` frontmatter as the source of truth. The two write paths now
	// agree. `postUpdateSchema` carries no `slug` key either, so nothing here can
	// write the column.
	if (title != null) {
		data.title = title
	}

	if (postBody != null) {
		data.body = postBody
		data.readingTime = calculateReadingTime(postBody)
	}

	try {
		// Serializable isolation matches the project PUT. Two concurrent
		// cross-section moves at READ COMMITTED could both observe the same
		// `previous.section` and miss one side's cache invalidation. The race
		// is benign (stale cache for one revalidate window, not corruption),
		// but Serializable closes it cheaply at single-admin volumes where
		// `serialization_failure` is essentially impossible. Under conflict
		// the route surfaces a generic 500 — same shape as the project PUT.
		// No retry loop: Prisma does NOT auto-retry serialization failures,
		// and re-running the txn from the client would need idempotency
		// guards on `auditLog` (must not double-fire) before that's safe.
		// The 500 is therefore NOT client-retriable — admin must re-issue
		// the PUT manually if it ever surfaces in practice.
		const { previous, post } = await prisma.$transaction(
			async (tx) => {
				// `body` + `description` are read inside the txn so the description
				// resolution below sees the same row state as the write.
				const previous = await tx.post.findUnique({
					where: { id },
					select: {
						section: true,
						slug: true,
						title: true,
						body: true,
						description: true,
					},
				})

				// The shared rule: a request that doesn't send `description` (the
				// Published toggle) or sends it unchanged leaves an authored one alone;
				// `""` derives one. `undefined` means Prisma skips the column.
				//
				// Resolved into a per-attempt copy rather than onto `data`: the
				// callback must not mutate state that outlives it, or a second run
				// would start from the first run's description. Prisma doesn't retry
				// serialization failures today, so this can't bite yet — but it would
				// be the kind of bug a retry loop introduces silently.
				const attemptData = { ...data }

				if (previous != null) {
					const description = descriptionForUpdate(previous, {
						title: title ?? previous.title,
						body: postBody ?? previous.body,
						description: incomingDescription,
					})

					if (description !== undefined) {
						attemptData.description = description
					}
				}

				const post = await tx.post.update({
					where: { id },
					data: attemptData,
				})

				return { previous, post }
			},
			{ isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
		)

		revalidatePost(post)

		// A cross-section move leaves the old detail page cached under its previous
		// tag; drop that one too so it 404s. Section is the only half of the tag
		// this route can still change — the slug is frozen above.
		if (previous != null && previous.section !== post.section) {
			expirePost(previous)
		}
		// Audit trail. Includes the prior section so cross-section moves are
		// visible in logs distinct from in-place body edits. `previousSlug` is
		// always null here and kept only to match the shared audit shape: this
		// route cannot rename a slug.
		auditLog("[api:admin:posts:PUT]", {
			id: post.id,
			slug: post.slug,
			section: post.section,
			sortOrder: null,
			previousSection: previous?.section ?? null,
			previousSlug: null,
			batchId: null,
		})

		return NextResponse.json(post)
	} catch (error) {
		// Slugs are unique per section, and the slug can't change here, so this is
		// a move onto a slug the other section already has.
		if (isPrismaUniqueConstraint(error)) {
			// eslint-disable-next-line no-console
			console.warn("[api:admin:posts:PUT] slug taken in the target section", {
				id,
				section: rest.section,
			})

			return NextResponse.json(
				{ error: "The other section already has a post with this slug" },
				{ status: 409 }
			)
		}

		const notFound = handlePrismaError(error, "[api:admin:posts:PUT]")

		if (notFound) {
			return notFound
		}

		return respondInternalError("[api:admin:posts:PUT]", error)
	}
}

export async function DELETE(
	request: Request,
	{ params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
	const unauthorized = await requireAdmin(request, "[api:admin:posts:DELETE]")

	if (unauthorized) {
		return unauthorized
	}

	const idResult = await parseIdParam(params)

	if (idResult instanceof NextResponse) {
		return idResult
	}

	const { id } = idResult

	try {
		const post = await prisma.post.delete({
			where: { id },
			// The body goes along for the media cleanup below: it names the blobs
			// of a post whose section was changed after its import.
			select: { section: true, slug: true, body: true },
		})

		expirePost(post)
		// Audit trail — deletions are the highest-stakes admin write.
		auditLog("[api:admin:posts:DELETE]", {
			id,
			slug: post.slug,
			section: post.section,
			sortOrder: null,
			previousSection: null,
			previousSlug: null,
			batchId: null,
		})
		// Last, and awaited: once the response is sent the function can be frozen
		// before the Blob calls finish. It never throws, so a failed cleanup still
		// answers 204 for a row that is gone.
		await cleanUpPostMedia(post, "[api:admin:posts:DELETE]")

		return new NextResponse(null, { status: 204 })
	} catch (error) {
		const notFound = handlePrismaError(error, "[api:admin:posts:DELETE]")

		if (notFound) {
			return notFound
		}

		return respondInternalError("[api:admin:posts:DELETE]", error)
	}
}
