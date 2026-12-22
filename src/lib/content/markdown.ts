import { toJsxRuntime } from "hast-util-to-jsx-runtime"
import { jsx, jsxs, Fragment } from "react/jsx-runtime"
import rehypePrettyCode from "rehype-pretty-code"
import rehypeStringify from "rehype-stringify"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"
import {
	capDescription,
	collapseWhitespace,
} from "@/lib/content/descriptionRules"
import { rehypeAbsoluteUrls } from "@/lib/content/rehypeAbsoluteUrls"
import { rehypeVideo, rendersAsVideo } from "@/lib/content/rehypeVideo"
import type { Nodes } from "mdast"
import type { ReactNode } from "react"
import type { Options } from "rehype-pretty-code"

// All processors are built once at module load and reused.
// `unified().use(...)` allocates a new pipeline object, so constructing per call
// is wasteful on hot paths (feed, blog page renders).

const prettyCodeOptions: Options = {
	theme: {
		light: "github-light",
		dark: "github-dark-dimmed",
	},
}

// Used by markdownToReact (blog pages). Includes rehype-pretty-code for
// Shiki syntax highlighting, whose output relies on CSS classes defined in the
// site's stylesheet — not suitable for contexts without that CSS (e.g. feeds).
function makePageProcessor(videoPreload: "metadata" | "none") {
	return unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkRehype)
		.use(rehypeVideo, { preload: videoPreload })
		.use(rehypePrettyCode, prettyCodeOptions)
}

const markdownProcessor = makePageProcessor("metadata")

// The blog list's cards: the same output, with videos that fetch nothing until
// played (`RehypeVideoOptions.preload`).
const cardMarkdownProcessor = makePageProcessor("none")

// Used by markdownToHtml (Atom feed <content>). Produces plain HTML without
// Shiki spans so the markup is self-contained and renders cleanly in any feed
// reader, which won't have access to the site's stylesheet. With a base URL,
// root-relative URLs come out absolute (`rehypeAbsoluteUrls`).
function makeHtmlProcessor(baseUrl: string | null) {
	const processor = unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkRehype)
		.use(rehypeVideo)

	if (baseUrl != null) {
		processor.use(rehypeAbsoluteUrls, { baseUrl })
	}

	return processor.use(rehypeStringify)
}

const htmlProcessor = makeHtmlProcessor(null)

// One per site origin, built on first use and kept, like the processors above.
// A deployment has one origin, so this holds one entry.
const htmlProcessorsByBase = new Map<
	string,
	ReturnType<typeof makeHtmlProcessor>
>()

function htmlProcessorFor(
	baseUrl: string | undefined
): ReturnType<typeof makeHtmlProcessor> {
	if (baseUrl == null) {
		return htmlProcessor
	}

	let processor = htmlProcessorsByBase.get(baseUrl)

	if (processor == null) {
		processor = makeHtmlProcessor(baseUrl)
		htmlProcessorsByBase.set(baseUrl, processor)
	}

	return processor
}

// Used by stripMarkdown (Atom feed <summary>). Parse-only — no rehype step
// needed because we extract text directly from the mdast, never produce HTML.
const textOnlyProcessor = unified().use(remarkParse).use(remarkGfm)

/**
 * Renders markdown to React nodes for display on blog pages. Includes Shiki
 * syntax highlighting.
 *
 * @param options.isListCard The blog list's card preview: videos in it fetch
 *   nothing until played, since a list page shows many of them.
 */
export async function markdownToReact(
	content: string,
	options: { isListCard?: boolean } = {}
): Promise<ReactNode> {
	const processor =
		options.isListCard === true ? cardMarkdownProcessor : markdownProcessor
	const hast = await processor.run(processor.parse(content))

	return toJsxRuntime(hast, { Fragment, jsx, jsxs })
}

/**
 * Renders markdown to an HTML string. Used for the Atom feed's `<content type="html">`.
 *
 * Intentionally omits syntax highlighting — feed readers don't load the site's
 * stylesheet, so Shiki's span-based output would render as unstyled monospace at
 * best and a wall of `<span>` tags at worst.
 *
 * @param options.baseUrl The site's origin. When set, root-relative image,
 *   video and link URLs come out absolute on it, which the feed needs.
 */
export async function markdownToHtml(
	content: string,
	options: { baseUrl?: string } = {}
): Promise<string> {
	const result = await htmlProcessorFor(options.baseUrl).process(content)

	return String(result)
}

const TRUNCATE_MIN_LENGTH = 900
const TRUNCATE_TARGET_LENGTH = 700

interface OffsetRange {
	start: number
	end: number
}

/**
 * Returns the source range of every code block.
 *
 * Asking the parser rather than scanning for fence delimiters covers the cases a
 * regex misses: tilde fences, fences indented up to three spaces, info strings,
 * indented (four-space) code blocks, and fences nested in a list or blockquote.
 */
function codeBlockRanges(markdown: string): OffsetRange[] {
	const tree = textOnlyProcessor.parse(markdown)
	const ranges: OffsetRange[] = []

	function walk(node: Nodes) {
		if (node.type === "code") {
			const start = node.position?.start.offset
			const end = node.position?.end.offset

			if (start != null && end != null) {
				ranges.push({ start, end })
			}

			return
		}

		if (!("children" in node)) {
			return
		}

		for (const child of node.children) {
			walk(child)
		}
	}

	walk(tree)

	return ranges
}

/** The code block `offset` sits inside, or `null` when it's outside them all. */
function enclosingRange(
	ranges: OffsetRange[],
	offset: number
): OffsetRange | null {
	return (
		ranges.find((range) => offset > range.start && offset < range.end) ?? null
	)
}

/**
 * The offset of the last blank line before a heading in `text`, or -1. A `#`
 * line inside a code block (`#if DEBUG`, a shell comment) isn't a heading.
 */
function lastHeadingBreakIn(text: string, codeBlocks: OffsetRange[]): number {
	let index = text.lastIndexOf("\n\n#")

	while (index > 0 && enclosingRange(codeBlocks, index) != null) {
		index = text.lastIndexOf("\n\n#", index - 1)
	}

	return index
}

/**
 * Truncates a raw markdown body at a paragraph boundary near `TRUNCATE_TARGET_LENGTH` chars,
 * but only if the body exceeds `TRUNCATE_MIN_LENGTH` chars. Returns the text and whether
 * it was truncated (to decide whether to show "Continue reading").
 *
 * Lives here rather than with the generic formatters because the cut has to
 * respect markdown block structure, which needs the parser — and `format.ts`
 * reaches client components, where importing the pipeline would ship Shiki to
 * the browser.
 */
export function truncateBody(body: string): {
	text: string
	isTruncated: boolean
} {
	if (body.length < TRUNCATE_MIN_LENGTH) {
		return { text: body, isTruncated: false }
	}

	const candidate = body.slice(0, TRUNCATE_TARGET_LENGTH)
	const lastBreak = candidate.lastIndexOf("\n\n")
	const paragraphCut = lastBreak > 0 ? lastBreak : TRUNCATE_TARGET_LENGTH

	// A code block can contain blank lines, so the paragraph cut above can land
	// inside one. Pull back to the block's start rather than emit half of it.
	// A block starting at offset 0 has nowhere to pull back to, so the partial
	// block stands — it still renders, since an unclosed fence runs to the end.
	const codeBlocks = codeBlockRanges(body)
	const cutBlock = enclosingRange(codeBlocks, paragraphCut)
	const codeSafeCut =
		cutBlock != null && cutBlock.start > 0 ? cutBlock.start : paragraphCut

	// Trim before a heading block so we don't show the heading without its
	// content. Runs after the code-block pull-back, which can itself strand a
	// heading that introduced the block.
	const slicedText = body.slice(0, codeSafeCut)
	const lastHeadingBreak = lastHeadingBreakIn(slicedText, codeBlocks)
	const finalCutPoint = lastHeadingBreak > 0 ? lastHeadingBreak : codeSafeCut

	// A pull-back cuts at the block's own start offset, which leaves the blank
	// line that preceded it dangling on the end.
	return { text: body.slice(0, finalCutPoint).trimEnd(), isTruncated: true }
}

function collectDefinitionSources(
	node: Nodes,
	markdown: string,
	out: string[]
) {
	if (node.type === "definition") {
		const start = node.position?.start.offset
		const end = node.position?.end.offset

		// Positions are always present on a tree straight from remark-parse, but
		// the mdast types mark them optional. Skip rather than emit a broken line.
		if (start != null && end != null) {
			out.push(markdown.slice(start, end))
		}

		return
	}

	if (!("children" in node)) {
		return
	}

	for (const child of node.children) {
		collectDefinitionSources(child, markdown, out)
	}
}

/**
 * Returns the link reference definitions (`[label]: /url "Title"`) found in a
 * markdown body, as their original source lines joined by blank lines.
 *
 * Definitions are conventionally written at the bottom of a post, so any excerpt
 * that cuts above them loses them, and every `[text][label]` in that excerpt
 * renders as literal brackets instead of a link. Appending the result of this to
 * a truncated excerpt restores those links. A definition whose label is never
 * referenced renders nothing, so returning all of them is safe.
 *
 * Slices the source by node position instead of rebuilding the line from
 * `label`/`url`/`title`, which keeps quoted titles and spaced URLs intact
 * without any escaping. The walk is recursive because a definition can sit
 * inside a blockquote or list item and still resolve document-wide.
 */
export function extractDefinitions(markdown: string): string {
	const tree = textOnlyProcessor.parse(markdown)
	const sources: string[] = []

	collectDefinitionSources(tree, markdown, sources)

	return sources.join("\n\n")
}

// Node types whose text content should be separated by whitespace when multiple
// appear as siblings, so paragraphs and table cells don't run together after
// joining.
const SEPARATED_TYPES = new Set([
	"paragraph",
	"heading",
	"blockquote",
	"listItem",
	"tableCell",
])

const BR_TAG = /^<br\s*\/?>$/i

function extractText(node: Nodes): string {
	// Fenced code blocks produce noise in plain-text excerpts; skip them entirely.
	if (node.type === "code") {
		return ""
	}

	// A hard break has no text of its own, but it does separate two words.
	if (node.type === "break") {
		return "\n"
	}

	// Raw HTML never renders (see `markdownToHtml`), so its tags are noise here
	// too. Inline, each tag is its own node and the text between them survives.
	if (node.type === "html") {
		return BR_TAG.test(node.value) ? "\n" : ""
	}

	// `image` / `imageReference` store their display text in `alt`, not `value`
	// or `children`. Treat alt text like link label text — it's narrative content
	// that belongs in the excerpt.
	if (node.type === "image" || node.type === "imageReference") {
		return node.alt ?? ""
	}

	if ("value" in node) {
		return node.value
	}

	const children = "children" in node ? node.children : []
	const text = children.map(extractText).join("")

	return SEPARATED_TYPES.has(node.type) ? text + "\n" : text
}

/**
 * Strips all markdown syntax and returns plain text. Used for the Atom feed's `<summary>`.
 *
 * `<summary>` is the short blurb shown in a feed reader's list view. It must be
 * plain text (Atom `type="text"`, the default) so readers can safely truncate and
 * display it without rendering HTML. The full post body goes in `<content type="html">`.
 * Fenced code blocks are omitted entirely (noise in a text excerpt); inline code
 * values are kept since they're often meaningful in-line.
 */
export function stripMarkdown(markdown: string): string {
	const tree = textOnlyProcessor.parse(markdown)

	return collapseWhitespace(extractText(tree))
}

/**
 * Derives a plain-text description from a post body for use as the OG/SEO meta
 * description and the Atom feed `<summary>`: strips markdown, then caps through
 * `capDescription`.
 *
 * Returns `""` for a body with no prose to excerpt (only a fenced code block, or
 * an image with no alt text). Callers that need a non-blank value fall back —
 * see `derivedDescription` in `postDescription.ts`, which uses the title and
 * caps it through the same helper, so every stored description is bounded no
 * matter which branch produced it.
 */
export function deriveDescription(markdown: string): string {
	return capDescription(stripMarkdown(markdown))
}

/**
 * How many videos in `markdown` have no alt text: image syntax that renders as
 * a `<video>` (`rendersAsVideo`) with an empty or blank alt. The alt is the
 * video's accessible name, so the post form warns while any is missing; the
 * "Upload video" button inserts one with the alt empty. A reference-style
 * image counts through the definition it points at. Code blocks don't count,
 * since they render as text.
 */
export function countVideosWithoutAlt(markdown: string): number {
	// Most bodies have no video at all; skip the parse for them.
	if (!/\.(?:mp4|webm)/i.test(markdown)) {
		return 0
	}

	const tree = textOnlyProcessor.parse(markdown)
	const urlByDefinition = new Map<string, string>()
	const unlabelled: { url?: string; identifier?: string }[] = []

	const visit = (node: Nodes): void => {
		if (node.type === "definition" && !urlByDefinition.has(node.identifier)) {
			urlByDefinition.set(node.identifier, node.url)
		} else if (
			(node.type === "image" || node.type === "imageReference") &&
			(node.alt ?? "").trim() === ""
		) {
			unlabelled.push(
				node.type === "image"
					? { url: node.url }
					: { identifier: node.identifier }
			)
		}

		if ("children" in node) {
			node.children.forEach(visit)
		}
	}

	visit(tree)

	return unlabelled.filter(({ url, identifier }) => {
		const src =
			url ?? (identifier == null ? null : urlByDefinition.get(identifier))

		return src != null && rendersAsVideo(src)
	}).length
}
