"use client"

import { useMemo, useRef } from "react"
import AdminForm from "@/components/admin/AdminForm"
import DescriptionField, {
	isDescriptionOverCap,
} from "@/components/admin/DescriptionField"
import ErrorMessage from "@/components/admin/ErrorMessage"
import ImageUpload from "@/components/admin/ImageUpload"
import MarkdownEditor from "@/components/admin/MarkdownEditor"
import SlugField from "@/components/admin/SlugField"
import { useAdminResource } from "@/components/admin/useAdminResource"
import { useFormState } from "@/components/admin/useFormState"
import { useUnsavedChangesGuard } from "@/components/admin/useUnsavedChangesGuard"
import { useUploadTracker } from "@/components/admin/useUploadTracker"
import VideoUpload from "@/components/admin/VideoUpload"
import { countVideosWithoutAlt } from "@/lib/content/markdown"
import { SECTIONS } from "@/lib/db/sections"
import { currentDatetimeString, followTitleSlug } from "@/lib/utils/format"
import type { MarkdownEditorHandle } from "@/components/admin/MarkdownEditor"

/**
 * How a video's markdown starts: image syntax up to where the alt text goes.
 * The renderer turns an image whose URL ends in a video extension into a
 * `<video>` (see `rehypeVideo`).
 */
const VIDEO_MARKDOWN_OPENING = "!["

interface Props {
	initialData?: {
		id: number
		title: string
		slug: string
		body: string
		section: string
		datetime: string
		description: string
		imageUrl: string | null
		published: boolean
	}
}

interface PostPayload {
	title: string
	/** Sent on create only; the update schema has no slug. */
	slug?: string
	body: string
	section: string
	datetime: string
	published: boolean
	/**
	 * Always sent, never omitted: the edit route reads an absent key as "leave the
	 * column" and `""` as "cleared, derive one". Required here so the type carries
	 * that contract rather than the comment at the send alone.
	 */
	description: string
	imageUrl: string | null
}

interface FormState {
	title: string
	slug: string
	section: string
	datetime: string
	published: boolean
	description: string
	imageUrl: string
	body: string
}

export default function PostForm({ initialData }: Props) {
	const isEditing = initialData != null
	const { save, remove, isSubmitting, hasSucceeded, error } =
		useAdminResource<PostPayload>({
			resource: "posts",
			id: initialData?.id ?? null,
		})

	// Single state object so a partial-update setter (`setField`) can stand in
	// for the seven individual `useState` setters this form used to carry. The
	// callback identity is stable across renders (no value/closure dependency)
	// so the heavy children — `MarkdownEditor`, `ImageUpload` — get the same
	// `onChange` reference on every render.
	const { state, setField, setState, isDirty } = useFormState<FormState>({
		title: initialData?.title ?? "",
		slug: initialData?.slug ?? "",
		section: initialData?.section ?? "tech",
		datetime: initialData?.datetime ?? currentDatetimeString(),
		published: initialData?.published ?? true,
		description: initialData?.description ?? "",
		imageUrl: initialData?.imageUrl ?? "",
		body: initialData?.body ?? "",
	})
	// Saving mid-upload would persist the row without the image or the video and
	// navigate away, aborting the request — the picked file lost with nothing
	// shown. A tracker rather than one boolean, because the image and a video
	// can upload at once and the first to land must not clear the other.
	const { isUploading, reportUploading } = useUploadTracker()
	// An upload in flight counts: its URL reaches the state only when it lands.
	useUnsavedChangesGuard((isDirty || isUploading) && !hasSucceeded)
	const editorRef = useRef<MarkdownEditorHandle>(null)
	const videosWithoutAlt = useMemo(
		() => countVideosWithoutAlt(state.body),
		[state.body]
	)

	// The alt text is left empty with the cursor inside it: it becomes the
	// video's accessible name, and only the author can write it. The hint under
	// the editor stays until it's written.
	function handleVideoUploaded(url: string) {
		editorRef.current?.insertBlock(
			`${VIDEO_MARKDOWN_OPENING}](${url})`,
			VIDEO_MARKDOWN_OPENING.length
		)
	}

	// On create, the slug follows the title until the author types their own. On
	// edit it is fixed, so the title changes alone.
	function handleTitleChange(title: string) {
		setState((prev) => ({
			...prev,
			title,
			slug: isEditing
				? prev.slug
				: followTitleSlug(prev.slug, prev.title, title),
		}))
	}

	async function handleSubmit(event: React.SyntheticEvent<HTMLFormElement>) {
		event.preventDefault()

		await save({
			title: state.title,
			...(isEditing ? {} : { slug: state.slug }),
			body: state.body,
			section: state.section,
			datetime: state.datetime,
			published: state.published,
			// Sent as typed, `""` included: an emptied field is how the edit route
			// tells "cleared, derive one" apart from a request that doesn't touch
			// the description. Omitting it would keep the old value.
			description: state.description,
			// `null`, not `undefined`, for an empty field: the edit route skips an
			// omitted key, so an image removed in the form would stay on the post.
			// (`""` isn't an option — the schema only accepts an http(s) URL or null.)
			imageUrl: state.imageUrl || null,
		})
	}

	return (
		<AdminForm onSubmit={handleSubmit} isLocked={isSubmitting}>
			<div className="flex flex-col gap-1.5">
				<label htmlFor="title" className="text-secondary text-sm font-medium">
					Title
				</label>
				<input
					id="title"
					type="text"
					required
					value={state.title}
					onChange={(e) => handleTitleChange(e.target.value)}
					className="admin-input"
				/>
			</div>

			<SlugField
				value={state.slug}
				onChange={(slug) => setField("slug", slug)}
				isLocked={isEditing}
				placeholder="my-first-post"
				hint={
					isEditing
						? "Fixed after creation, so the post's URL never moves."
						: "Fills from the title until you edit it. Sets the URL, and can't change after the first save."
				}
			/>

			<div className="flex flex-col gap-1.5">
				<label htmlFor="section" className="text-secondary text-sm font-medium">
					Section
				</label>
				<select
					id="section"
					value={state.section}
					onChange={(e) => setField("section", e.target.value)}
					className="admin-input"
				>
					{SECTIONS.map((s) => (
						<option key={s} value={s}>
							{s}
						</option>
					))}
				</select>
			</div>

			<div className="flex flex-col gap-1.5">
				<label
					htmlFor="datetime"
					className="text-secondary text-sm font-medium"
				>
					Datetime
				</label>
				<input
					id="datetime"
					type="text"
					value={state.datetime}
					onChange={(e) => setField("datetime", e.target.value)}
					placeholder="yyyy-MM-dd-HHmm"
					className="admin-input font-mono"
				/>
			</div>

			<div className="flex flex-col gap-1.5">
				{/* Section heading, not a form control label — the inner `<label>`
					below wraps and toggles the checkbox. Rendered as a `<span>` so
					clicking it doesn't appear to be tied to a control and assistive
					tech doesn't announce it as an empty label. */}
				<span className="text-secondary text-sm font-medium">Published</span>
				<label className="flex items-center gap-2">
					<input
						type="checkbox"
						checked={state.published}
						onChange={(e) => setField("published", e.target.checked)}
						className="accent-accent h-4 w-4"
					/>
					<span className="text-primary text-sm">
						{state.published ? "Published" : "Draft"}
					</span>
				</label>
			</div>

			<DescriptionField
				value={state.description}
				onChange={(v) => setField("description", v)}
				placeholder="Optional. The meta description for search, social cards and the feed; derived from the body when empty."
			/>

			<ImageUpload
				value={state.imageUrl}
				onChange={(v) => setField("imageUrl", v)}
				label="Image"
				onUploadingChange={(value) => reportUploading("image", value)}
			/>

			<div className="flex flex-col gap-1.5">
				<div className="flex items-start justify-between gap-2">
					{/* `MarkdownEditor` is a composite component (toolbar + textarea + preview),
						so there's no single input element to bind via `htmlFor`. Heading
						styled like a label rather than declared as one. */}
					<span className="text-secondary text-sm font-medium">Body</span>
					<VideoUpload
						onUploaded={handleVideoUploaded}
						onUploadingChange={(value) => reportUploading("video", value)}
					/>
				</div>
				<MarkdownEditor
					ref={editorRef}
					value={state.body}
					onChange={(v) => setField("body", v)}
					placeholder="Write your post in markdown…"
				/>
				{/* A hint, not a block: a draft can be saved mid-thought. */}
				{videosWithoutAlt > 0 && (
					<p className="text-xs text-amber-600 dark:text-amber-400">
						{videosWithoutAlt === 1 ? (
							<>
								A video has no alt text, so screen readers can&apos;t name it.
								Write it between <code>![</code> and <code>]</code>.
							</>
						) : (
							<>
								{videosWithoutAlt} videos have no alt text, so screen readers
								can&apos;t name them. Write each between <code>![</code> and{" "}
								<code>]</code>.
							</>
						)}
					</p>
				)}
			</div>

			{error && <ErrorMessage>{error}</ErrorMessage>}

			<div className="flex items-center justify-between">
				<button
					type="submit"
					disabled={
						isSubmitting ||
						isUploading ||
						isDescriptionOverCap(state.description)
					}
					className="admin-submit-btn"
				>
					{isSubmitting ? "Saving…" : "Save post"}
				</button>

				{isEditing && (
					<button
						type="button"
						onClick={remove}
						disabled={isSubmitting}
						className="admin-delete-btn"
					>
						Delete
					</button>
				)}
			</div>
		</AdminForm>
	)
}
