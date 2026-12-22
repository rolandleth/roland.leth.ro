// Guide importer: loads a `guides/` folder into the guides + topics tables.
//
//   yarn db:import-guides ../reckon/marketing/content/guides --dry-run
//   yarn db:import-guides ../reckon/marketing/content/guides
//   yarn db:import-guides ../reckon/marketing/content/guides --overwrite
//
// Layout — the directory is the grouping:
//
//   guides/
//     2026-07-17-How calibrated are you.md    ungrouped guide
//     making-better-decisions/
//       2026-07-17-How to keep a decision journal.md
//       index.md                              the topic hub
//     drafts/                                 never imported
//
// One level of nesting only. Filenames are for disk sorting; slug and title come
// from frontmatter. Topics are written before guides in the same run so a
// brand-new topic and its guides import together.
//
// Create-only by default; `--overwrite` updates existing rows in place (never
// touching `published` — importing is the decision to publish, `drafts/` is how
// you don't). Unchanged files plan zero writes, so re-runs are idempotent.
//
// Direct Prisma writes: this deliberately skips the admin API, so it cannot bust
// the site's caches. After a run with writes, paste the printed slugs into the
// admin dashboard's Revalidate panel (the guides row).
//
// Targets prod by running with prod credentials (DATABASE_URL) in `.env`, the
// one file the scripts load; see `SCRIPT_CREDENTIALS_HINT`. Always `--dry-run`
// first.

import "dotenv/config"
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import {
	makeScriptPrisma,
	SCRIPT_TRANSACTION_OPTIONS,
} from "@/lib/db/scriptPrisma"
import { parseScriptArgs } from "@/lib/import/cliArgs"
import {
	changedGuidePages,
	DRAFTS_FOLDER,
	type ExistingGuideContent,
	type GuideSourceFile,
	parseGuideFiles,
	type GuideWarning,
	planGuideImport,
	type SkippedFile,
	TOPIC_FILENAME,
	UNCHANGED_SKIP_REASON,
} from "@/lib/import/guideImport"
import { sortedMarkdownNames } from "@/lib/import/markdownFiles"
import { readScriptDatabase } from "@/lib/import/scriptEnv"

// #region CLI

const cli = parseScriptArgs(process.argv.slice(2), {
	command: "yarn db:import-guides",
	positionals: { count: "one", name: "guides-folder" },
	knownFlags: new Set(["--overwrite", "--dry-run"]),
})
const isDryRun = cli.flags.has("--dry-run")
const isOverwrite = cli.flags.has("--overwrite")

// #endregion

// #region helpers

/**
 * Walks the guides root one level deep: root `*.md` files are ungrouped guides,
 * each subfolder is a topic (`index.md`) plus its guides. `drafts/` is skipped
 * outright, and nothing recurses past one level — a deeper tree is a layout
 * mistake, and silently flattening it would import guides under the wrong topic.
 */
async function readGuideFiles(root: string): Promise<GuideSourceFile[]> {
	const entries = await readdir(root, { withFileTypes: true })
	const files: GuideSourceFile[] = []

	const rootNames = sortedMarkdownNames(entries)

	for (const name of rootNames) {
		files.push({
			relativePath: name,
			filename: name,
			content: await readFile(path.join(root, name), "utf8"),
			topicFolder: null,
			isTopicFile: false,
		})
	}

	const folders = entries
		.filter((entry) => entry.isDirectory() && entry.name !== DRAFTS_FOLDER)
		.map((entry) => entry.name)
		.sort()

	for (const folder of folders) {
		const topicEntries = await readdir(path.join(root, folder), {
			withFileTypes: true,
		})
		const names = sortedMarkdownNames(topicEntries)

		for (const entry of topicEntries) {
			if (entry.isDirectory()) {
				console.warn(
					`  ! ${path.join(folder, entry.name)}/ — not read: guides go one folder deep`
				)
			}
		}

		for (const name of names) {
			files.push({
				relativePath: path.join(folder, name),
				filename: name,
				content: await readFile(path.join(root, folder, name), "utf8"),
				topicFolder: folder,
				isTopicFile: name === TOPIC_FILENAME,
			})
		}
	}

	return files
}

/** Reads everything the plan compares the batch with. */
async function readStoredContent(
	prisma: ReturnType<typeof makeScriptPrisma>,
	{
		topicSlugs,
		guideSlugs,
	}: { topicSlugs: readonly string[]; guideSlugs: readonly string[] }
): Promise<ExistingGuideContent> {
	const batchTopics = { slug: { in: [...topicSlugs] } }
	const batchGuides = { slug: { in: [...guideSlugs] } }
	const [
		topics,
		guides,
		topicsWithGuideSlugs,
		guidesWithTopicSlugs,
		groupedGuides,
		projects,
	] = await Promise.all([
		prisma.guideTopic.findMany({
			where: batchTopics,
			select: {
				id: true,
				slug: true,
				title: true,
				shortDescription: true,
				description: true,
				projectSlug: true,
			},
		}),
		prisma.guide.findMany({
			where: batchGuides,
			select: {
				id: true,
				slug: true,
				title: true,
				description: true,
				body: true,
				projectSlug: true,
				topicId: true,
				// Current topic slug so the planner can detect a folder move even
				// when the guide's content is otherwise unchanged.
				topic: { select: { slug: true } },
				sortOrder: true,
				readingTime: true,
				publishedAt: true,
			},
		}),
		prisma.guideTopic.findMany({ where: batchGuides, select: { slug: true } }),
		prisma.guide.findMany({ where: batchTopics, select: { slug: true } }),
		prisma.guideTopic.findMany({
			where: batchTopics,
			select: { slug: true, guides: { select: { slug: true } } },
		}),
		prisma.project.findMany({ select: { slug: true } }),
	])

	return {
		topicsBySlug: new Map(topics.map(({ slug, ...row }) => [slug, row])),
		guidesBySlug: new Map(
			guides.map(({ slug, topic, ...row }) => [
				slug,
				{ ...row, topicSlug: topic?.slug ?? null },
			])
		),
		slugsOwnedByTopics: new Set(topicsWithGuideSlugs.map((row) => row.slug)),
		slugsOwnedByGuides: new Set(guidesWithTopicSlugs.map((row) => row.slug)),
		guideSlugsByTopic: new Map(
			groupedGuides.map((topic) => [
				topic.slug,
				topic.guides.map((guide) => guide.slug),
			])
		),
		projectSlugs: new Set(projects.map((row) => row.slug)),
	}
}

/** Prints one line per skip, except unchanged files (a re-run's dominant case). */
function printSkips(skipped: readonly SkippedFile[]): void {
	for (const skip of skipped) {
		if (skip.reason === UNCHANGED_SKIP_REASON) {
			continue
		}

		console.log(`  · ${skip.relativePath} — ${skip.reason}`)
	}
}

/**
 * Prints warnings under their own heading, so they can't be read as skips —
 * these files DID import, they just look like a mistake. Printed on a dry run
 * and a real one alike: on a dry run it's the whole point, and on a real one it
 * would be worse to write the row silently.
 */
function printWarnings(warnings: readonly GuideWarning[]): void {
	if (warnings.length === 0) {
		return
	}

	console.log(`\nWarnings (${warnings.length}):`)

	for (const warning of warnings) {
		console.log(`  ! ${warning.relativePath} — ${warning.message}`)
	}
}

// #endregion

// #region main

async function main(): Promise<void> {
	if (cli.problem != null) {
		console.error(cli.problem)
		process.exitCode = 1

		return
	}

	const root = cli.positionals[0]
	const files = await readGuideFiles(root)

	if (files.length === 0) {
		console.error(`No .md files in ${root}. Nothing to import.`)
		process.exitCode = 1

		return
	}

	console.log(
		`${isDryRun ? "DRY RUN — " : ""}importing ${files.length} file(s) from ` +
			`${path.relative(process.cwd(), path.resolve(root)) || "."}` +
			(isOverwrite ? " (overwrite)" : "")
	)
	console.log(`  database: ${readScriptDatabase().target}`)

	const parsed = parseGuideFiles(files)
	const prisma = makeScriptPrisma()

	try {
		const plan = planGuideImport(
			parsed,
			await readStoredContent(prisma, {
				topicSlugs: parsed.topics.map((topic) => topic.slug),
				guideSlugs: parsed.guides.map((guide) => guide.slug),
			}),
			{ overwrite: isOverwrite }
		)
		const skipped = [...parsed.skipped, ...plan.skipped]

		for (const create of plan.topicCreates) {
			console.log(`  + ${create.relativePath} → topic ${create.slug}`)
		}
		for (const update of plan.topicUpdates) {
			console.log(
				`  ~ ${update.relativePath} → topic ${update.slug} (${Object.keys(update.data).join(", ")})`
			)

			if (update.projectCascade.length > 0) {
				console.log(
					`      its new project also goes to: ${update.projectCascade.join(", ")}`
				)
			}
		}
		for (const create of plan.guideCreates) {
			console.log(`  + ${create.relativePath} → ${create.slug}`)
		}
		for (const update of plan.guideUpdates) {
			const changedFields = Object.keys(update.data)
			// Empty `data` on an update means only the topic membership changed (a
			// pure folder move); the shell applies the new `topicId` from the folder.
			const changeLabel =
				changedFields.length > 0 ? changedFields.join(", ") : "topic"
			console.log(
				`  ~ ${update.relativePath} → ${update.slug} (${changeLabel})`
			)
		}
		printSkips(skipped)
		printWarnings(parsed.warnings)

		const writeCount =
			plan.topicCreates.length +
			plan.topicUpdates.length +
			plan.guideCreates.length +
			plan.guideUpdates.length

		if (isDryRun) {
			console.log(
				`\nDry run complete: ${plan.topicCreates.length + plan.guideCreates.length} to create, ` +
					`${plan.topicUpdates.length + plan.guideUpdates.length} to update, ` +
					`${skipped.length} skipped — nothing written.`
			)

			return
		}

		if (writeCount === 0) {
			console.log(
				`\nImport complete: nothing to write, ${skipped.length} skipped.`
			)

			return
		}

		await prisma.$transaction(async (tx) => {
			for (const create of plan.topicCreates) {
				await tx.guideTopic.create({
					data: {
						slug: create.slug,
						title: create.title,
						shortDescription: create.shortDescription,
						description: create.description,
						projectSlug: create.projectSlug,
					},
				})
			}

			for (const update of plan.topicUpdates) {
				await tx.guideTopic.update({
					where: { id: update.id },
					data: update.data,
				})

				if (update.projectCascade.length > 0) {
					await tx.guide.updateMany({
						where: { slug: { in: [...update.projectCascade] } },
						data: { projectSlug: update.data.projectSlug },
					})
				}
			}

			// Resolved after the topic writes so a guide can join a topic created
			// in this same run. One `findMany` rather than a `findUnique` per
			// topic, so the serializable transaction holds its lock for a single
			// round-trip instead of N.
			const topicRows = await tx.guideTopic.findMany({
				where: { slug: { in: parsed.topics.map((topic) => topic.slug) } },
				select: { id: true, slug: true },
			})
			const idBySlug = new Map(topicRows.map((row) => [row.slug, row.id]))
			const folderToId = new Map<string, number>()

			for (const topic of parsed.topics) {
				const id = idBySlug.get(topic.slug)

				if (id != null) {
					folderToId.set(topic.folder, id)
				}
			}

			const topicIdFor = (folder: string | null): number | null => {
				if (folder == null) {
					return null
				}

				const id = folderToId.get(folder)

				// The plan skips the guides of a topic it can't write, so this is a
				// topic deleted since the plan was made. Going on would ungroup them.
				if (id == null) {
					throw new Error(
						`The topic for "${folder}" is no longer in the database. Nothing was written; run the import again.`
					)
				}

				return id
			}

			for (const create of plan.guideCreates) {
				await tx.guide.create({
					data: {
						slug: create.slug,
						title: create.title,
						description: create.description,
						body: create.body,
						projectSlug: create.projectSlug,
						topicId: topicIdFor(create.topicFolder),
						sortOrder: create.sortOrder,
						readingTime: create.readingTime,
						published: true,
						// Authored, from the filename's date prefix — not the wall
						// clock, so a re-import into a fresh DB reproduces the same
						// dates rather than re-aging every guide to today.
						publishedAt: create.publishedAt,
					},
				})
			}

			for (const update of plan.guideUpdates) {
				await tx.guide.update({
					where: { id: update.id },
					// Topic membership comes from the folder on every run, so a moved
					// file re-groups its guide without changing its URL.
					data: { ...update.data, topicId: topicIdFor(update.topicFolder) },
				})
			}
		}, SCRIPT_TRANSACTION_OPTIONS)

		console.log(
			`\nImport complete: ${plan.topicCreates.length + plan.guideCreates.length} created, ` +
				`${plan.topicUpdates.length + plan.guideUpdates.length} updated, ${skipped.length} skipped.`
		)

		// Script writes bypass the app, so `unstable_cache` tags aren't busted.
		console.log(
			"\nChanged guides (paste into the admin dashboard's Revalidate panel):"
		)
		console.log(changedGuidePages(plan).join(", "))
	} finally {
		await prisma.$disconnect()
	}
}

main().catch((error) => {
	// Log the full error (not just its message) so an unexpected failure — a
	// serializable-conflict abort, a Prisma error — surfaces its stack in CI
	// logs instead of a bare one-line message.
	console.error(error)
	process.exit(1)
})

// #endregion
