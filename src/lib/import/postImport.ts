// Pure, I/O-free core of post ingestion. Mirrors the `projectImport.ts`
// split: everything here is deterministic and unit-tested; the import script
// (`scripts/import-posts.ts`) is the thin imperative shell that reads files
// and writes to the DB. The admin bulk endpoint shares `parsePostFiles`, so
// the two ingestion paths can't drift on which files import and under what
// slug (it ignores `slugRewrite` — an upload can't be written back).
//
// Title source of truth is the file's `title:` frontmatter, NOT the filename.
// The filename (`yyyy-MM-dd[-HHmm]-<label>.md`) is authoritative only for the
// datetime; its text label is decorative (it can't hold `:`/`/`/accents that
// real titles do).
//
// Slug source of truth is the file's `slug:` frontmatter, and it is required:
// a file without one is skipped, never given a slug derived from its title.
// A non-canonical value is normalized through `createSlug`, and the parse
// carries the rewritten file content so the shell can write the fix back into
// the source file.

import { parseBulkImportFilename } from "@/lib/api/bulkImportParser"
import { postFileSchema } from "@/lib/api/schemas"
import {
	descriptionForCreate,
	descriptionForUpdate,
} from "@/lib/content/postDescription"
import { parseFrontmatter, setFrontmatterSlug } from "@/lib/import/frontmatter"
import {
	calculateReadingTime,
	createSlug,
	isFutureDatetime,
	SLUG_MAX_LENGTH,
} from "@/lib/utils/format"
import type { Section } from "@/lib/db/sections"
import type { ZodError } from "zod"

export type ImportFile = {
	filename: string
	content: string
}

/** A pending write-back of the resolved `slug:` line into the source file. */
export type SlugRewrite = {
	/** The full file content with the resolved `slug:` line in place. */
	content: string
	/** The `slug:` value being replaced, as the file wrote it. */
	previous: string
}

export type ParsedPostFile = {
	filename: string
	title: string
	slug: string
	datetime: string
	body: string
	/** The file's `description:` line, or `null` to derive one from the body. */
	description: string | null
	/** Non-null when the source file's `slug:` line needs rewriting (normalized); the shell persists it. */
	slugRewrite: SlugRewrite | null
}

export type SkippedFile = {
	filename: string
	reason: string
}

/**
 * Skip reason for an overwrite that resolved to zero field changes. Shared so
 * the importer can roll these up into a count instead of listing every file.
 */
export const UNCHANGED_SKIP_REASON = "Unchanged"

/** The slice of an existing row the overwrite path needs. */
export type ExistingPost = {
	id: number
	title: string
	body: string
	description: string
	datetime: string
	readingTime: string | null
}

export type PlannedCreate = {
	filename: string
	title: string
	slug: string
	section: Section
	body: string
	description: string
	datetime: string
	readingTime: string
	published: boolean
}

// `published` is deliberately absent: an overwrite must never flip it. A
// past-dated typo fix would otherwise unpublish a live post via the
// future-dated-means-published creation rule, and a manually-toggled draft
// would silently go live.
export type PostUpdateData = {
	title?: string
	body?: string
	description?: string
	datetime?: string
	readingTime?: string
}

export type PlannedUpdate = {
	filename: string
	id: number
	slug: string
	data: PostUpdateData
}

export type ImportPlan = {
	creates: PlannedCreate[]
	updates: PlannedUpdate[]
	skipped: SkippedFile[]
}

/**
 * Resolves a file's slug from its `slug:` line: the value itself when
 * canonical, otherwise `createSlug` applied to it — `createSlug` is idempotent
 * on a well-formed slug, so it doubles as the canonical-shape check. Returns a
 * skip reason instead when the line is missing, blank, normalizes to "", or
 * is longer than `SLUG_MAX_LENGTH` once normalized.
 *
 * Never falls back to the title. A title-derived slug could match an older
 * post's, and the plan, which matches rows by slug, then treated the new file
 * as that post re-dated: `--overwrite` replaced the older post's title, body
 * and date.
 */
function resolveSlug(
	fileSlug: string | null
): { slug: string; written: string } | { skipReason: string } {
	if (fileSlug == null) {
		return { skipReason: "Missing `slug:` frontmatter" }
	}

	if (fileSlug === "") {
		return { skipReason: "`slug:` is blank" }
	}

	const slug = createSlug(fileSlug)

	if (slug === "") {
		return { skipReason: "`slug:` normalizes to an empty slug" }
	}

	// Skipped, not cut: a truncated slug would be a URL nobody authored, and the
	// admin form and API reject the same length.
	if (slug.length > SLUG_MAX_LENGTH) {
		return {
			skipReason: `\`slug:\` is longer than ${SLUG_MAX_LENGTH} characters`,
		}
	}

	return { slug, written: fileSlug }
}

/**
 * The pending `slug:` write-back for a file, or `null` when the file is already
 * byte-for-byte canonical. Comparing the rewritten content against the original
 * — rather than the parsed slug against the resolved one — catches drift that
 * parses equal but differs on disk (a quoted value, trailing whitespace), so
 * the pass actually heals it instead of leaving it in place.
 */
function slugRewriteFor(
	content: string,
	written: string,
	slug: string
): SlugRewrite | null {
	const rewritten = setFrontmatterSlug(content, slug)

	if (rewritten === content) {
		return null
	}

	return { content: rewritten, previous: written }
}

/**
 * Parses each file into a title (from frontmatter), slug (from frontmatter,
 * resolved through `createSlug`), datetime (from the filename), and body,
 * partitioning out per-file skips: malformed filename, missing frontmatter
 * title, missing or empty slug, in-batch duplicate, empty body. A file whose
 * `slug:` was non-canonical carries a `slugRewrite` with the corrected file
 * content for the shell to persist.
 */
export function parsePostFiles(files: readonly ImportFile[]): {
	parsed: ParsedPostFile[]
	skipped: SkippedFile[]
} {
	const candidates: ParsedPostFile[] = []
	const skipped: SkippedFile[] = []

	for (const file of files) {
		const filenameResult = parseBulkImportFilename(file.filename)

		if (!filenameResult.ok) {
			skipped.push({ filename: file.filename, reason: filenameResult.reason })
			continue
		}

		const {
			title,
			slug: fileSlug,
			description,
			body,
		} = parseFrontmatter(file.content)

		if (title == null) {
			skipped.push({
				filename: file.filename,
				reason: "Missing `title:` frontmatter",
			})
			continue
		}

		const resolution = resolveSlug(fileSlug)

		if ("skipReason" in resolution) {
			skipped.push({ filename: file.filename, reason: resolution.skipReason })
			continue
		}

		const { slug, written } = resolution

		if (body.trim() === "") {
			skipped.push({
				filename: file.filename,
				reason: "Body is empty",
			})
			continue
		}

		candidates.push({
			filename: file.filename,
			title,
			slug,
			datetime: filenameResult.datetime,
			body,
			description,
			slugRewrite: slugRewriteFor(file.content, written, slug),
		})
	}

	const filesBySlug = Map.groupBy(candidates, (file) => file.slug)
	const parsed: ParsedPostFile[] = []

	for (const file of candidates) {
		const reason = duplicateSkipReason(file, filesBySlug.get(file.slug) ?? [])

		if (reason == null) {
			parsed.push(file)
		} else {
			skipped.push({ filename: file.filename, reason })
		}
	}

	return { parsed, skipped }
}

/**
 * Why `file` loses its slug to another of the `sharing` files, or `null` when it
 * keeps it. The oldest file owns the slug, by the datetime in its name: the
 * later one is the copy whose `slug:` was left unchanged. Files at the same
 * datetime (two dates with no time, say) all skip: nothing says which is the
 * copy, and importing the wrong one with `--overwrite` replaces the other's post.
 */
function duplicateSkipReason(
	file: ParsedPostFile,
	sharing: readonly ParsedPostFile[]
): string | null {
	// `yyyy-MM-dd-HHmm` is fixed-width, so string order is chronological.
	const rivals = sharing.filter(
		(other) => other !== file && other.datetime <= file.datetime
	)

	if (rivals.length === 0) {
		return null
	}

	return `Duplicate slug within this batch: "${file.slug}" is also in ${rivals
		.map((rival) => rival.filename)
		.join(", ")}`
}

function describeIssues(error: ZodError): string {
	return error.issues
		.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
		.join("; ")
}

type PlanStep =
	| { kind: "create"; create: PlannedCreate }
	| { kind: "update"; update: PlannedUpdate }
	| { kind: "skip"; reason: string }

export type PostFileValidation =
	| {
			ok: true
			/** The file's title as the schema normalizes it. */
			title: string
			/** The file's description as the schema normalizes it; `undefined` when the file has none. */
			description: string | undefined
	  }
	| { ok: false; reason: string }

/**
 * Validates a parsed file against `postFileSchema` — the admin API's contract
 * minus the slug, which `resolveSlug` has already settled on this path — so a
 * row the admin couldn't have written can't enter through the script or the
 * bulk upload either. The file's `description:` rides along, so
 * one past the schema's cap is a skip rather than a row the edit form can't save.
 *
 * Returns the title and description as the schema outputs them (whitespace
 * collapsed), or the formatted issues as a skip reason. Callers store these, not
 * the parsed file's fields: the parser trims only the ends, so a raw title keeps
 * any inner run of spaces or tabs the schema measured without.
 */
export function validatePostFile(
	file: ParsedPostFile,
	section: Section
): PostFileValidation {
	const result = postFileSchema.safeParse({
		title: file.title,
		body: file.body,
		datetime: file.datetime,
		description: file.description ?? undefined,
		section,
	})

	if (!result.success) {
		return { ok: false, reason: describeIssues(result.error) }
	}

	return {
		ok: true,
		title: result.data.title,
		description: result.data.description ?? undefined,
	}
}

function planCreate(
	file: ParsedPostFile,
	options: { section: Section; now: string }
): PlanStep {
	const validation = validatePostFile(file, options.section)

	if (!validation.ok) {
		return { kind: "skip", reason: validation.reason }
	}

	return {
		kind: "create",
		create: {
			filename: file.filename,
			title: validation.title,
			slug: file.slug,
			section: options.section,
			body: file.body,
			description: descriptionForCreate(
				{ title: validation.title, body: file.body },
				validation.description
			),
			datetime: file.datetime,
			readingTime: calculateReadingTime(file.body),
			// Same rule as the bulk endpoint: future-dated files import as
			// published so the scheduled-post auto-surface logic picks them
			// up; past-dated files land as drafts for review.
			published: isFutureDatetime(file.datetime, options.now),
		},
	}
}

function planOverwrite(
	file: ParsedPostFile,
	existing: ExistingPost,
	section: Section
): PlanStep {
	const validation = validatePostFile(file, section)

	if (!validation.ok) {
		return { kind: "skip", reason: validation.reason }
	}

	const data: PostUpdateData = {}

	// The normalized title on both sides of the comparison: a file title that
	// differs from the stored one only by a whitespace run plans no update, and a
	// stored title from before the collapse rule is rewritten to its collapsed form.
	if (validation.title !== existing.title) {
		data.title = validation.title
	}

	if (file.datetime !== existing.datetime) {
		data.datetime = file.datetime
	}

	if (file.body !== existing.body) {
		data.body = file.body

		const readingTime = calculateReadingTime(file.body)

		if (readingTime !== (existing.readingTime ?? "")) {
			data.readingTime = readingTime
		}
	}

	// Outside the body guard on purpose: a file's `description:` line can change
	// on its own, and that edit has to land without a body change to carry it.
	// The same rule as the admin edit route: a line that differs is the content
	// repo speaking and wins, even over one authored in the admin; no line, or
	// one equal to the stored value, keeps an authored description and lets a
	// derived one follow the new body.
	const description = descriptionForUpdate(existing, {
		title: validation.title,
		body: file.body,
		description: validation.description,
	})

	if (description !== undefined) {
		data.description = description
	}

	if (Object.keys(data).length === 0) {
		return { kind: "skip", reason: UNCHANGED_SKIP_REASON }
	}

	return {
		kind: "update",
		update: { filename: file.filename, id: existing.id, slug: file.slug, data },
	}
}

function planFile(
	file: ParsedPostFile,
	existing: ExistingPost | undefined,
	options: { section: Section; now: string; overwrite: boolean }
): PlanStep {
	if (existing == null) {
		return planCreate(file, options)
	}

	if (!options.overwrite) {
		return {
			kind: "skip",
			reason: "A post with this slug already exists (use --overwrite)",
		}
	}

	return planOverwrite(file, existing, options.section)
}

/**
 * Builds the import plan: creates for unknown slugs, updates for known ones
 * (only with `overwrite`), skips for everything else. Derived fields (description,
 * readingTime) are computed after schema validation, same as the bulk
 * endpoint. Updates carry only the fields that actually changed, so a re-run
 * over an unchanged folder plans zero writes.
 */
export function planPostImport(
	parsed: ParsedPostFile[],
	existingBySlug: ReadonlyMap<string, ExistingPost>,
	options: { section: Section; now: string; overwrite: boolean }
): ImportPlan {
	const creates: PlannedCreate[] = []
	const updates: PlannedUpdate[] = []
	const skipped: SkippedFile[] = []

	for (const file of parsed) {
		const step = planFile(file, existingBySlug.get(file.slug), options)

		if (step.kind === "create") {
			creates.push(step.create)
		} else if (step.kind === "update") {
			updates.push(step.update)
		} else {
			skipped.push({ filename: file.filename, reason: step.reason })
		}
	}

	return { creates, updates, skipped }
}

/**
 * A line-level multiset diff between two bodies, for the importer's `--verbose`
 * dry-run: `removed` is lines in the DB body not present in the file body,
 * `added` is the reverse. Order-insensitive (a moved line shows as neither), so
 * it's a "what changed" glance, not a formal patch — enough to tell a trivial
 * whitespace drift from a substantive one before deciding to overwrite.
 */
export function diffBodyLines(
	dbBody: string,
	fileBody: string
): { removed: string[]; added: string[] } {
	const countLines = (body: string): Map<string, number> => {
		const counts = new Map<string, number>()

		for (const line of body.split("\n")) {
			counts.set(line, (counts.get(line) ?? 0) + 1)
		}

		return counts
	}

	const dbCounts = countLines(dbBody)
	const fileCounts = countLines(fileBody)
	const excess = (
		source: Map<string, number>,
		other: Map<string, number>
	): string[] => {
		const out: string[] = []

		for (const [line, count] of source) {
			const surplus = count - (other.get(line) ?? 0)

			for (let i = 0; i < surplus; i += 1) {
				out.push(line)
			}
		}

		return out
	}

	return {
		removed: excess(dbCounts, fileCounts),
		added: excess(fileCounts, dbCounts),
	}
}
