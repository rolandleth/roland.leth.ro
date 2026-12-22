"use client"

import { useCallback } from "react"
import AdminForm from "@/components/admin/AdminForm"
import DescriptionField, {
	isDescriptionOverCap,
} from "@/components/admin/DescriptionField"
import ErrorMessage from "@/components/admin/ErrorMessage"
import {
	type GuideFormProjectOption,
	type GuideFormTopicOption,
	NONE,
} from "@/components/admin/guideFormOptions"
import MarkdownEditor from "@/components/admin/MarkdownEditor"
import SlugField from "@/components/admin/SlugField"
import { useAdminResource } from "@/components/admin/useAdminResource"
import { useFormState } from "@/components/admin/useFormState"
import { useUnsavedChangesGuard } from "@/components/admin/useUnsavedChangesGuard"

interface Props {
	initialData?: {
		id: number
		slug: string
		title: string
		description: string
		body: string
		projectSlug: string | null
		topicId: number | null
		sortOrder: number
		published: boolean
	}
	topics: GuideFormTopicOption[]
	projects: GuideFormProjectOption[]
}

interface GuidePayload {
	slug: string
	title: string
	description: string
	body: string
	projectSlug: string | null
	topicId: number | null
	sortOrder: number
	published: boolean
}

interface FormState {
	slug: string
	title: string
	description: string
	body: string
	projectSlug: string
	topicId: string
	sortOrder: string
	published: boolean
}

export default function GuideForm({ initialData, topics, projects }: Props) {
	const isEditing = initialData != null
	const { save, remove, isSubmitting, hasSucceeded, error } =
		useAdminResource<GuidePayload>({
			resource: "guides",
			id: initialData?.id ?? null,
		})

	const { state, setField, setState, isDirty } = useFormState<FormState>({
		slug: initialData?.slug ?? "",
		title: initialData?.title ?? "",
		description: initialData?.description ?? "",
		body: initialData?.body ?? "",
		projectSlug: initialData?.projectSlug ?? NONE,
		topicId: initialData?.topicId != null ? String(initialData.topicId) : NONE,
		sortOrder: String(initialData?.sortOrder ?? 0),
		published: initialData?.published ?? true,
	})
	useUnsavedChangesGuard(isDirty && !hasSucceeded)

	/**
	 * Picking a topic adopts its project: the API rejects a guide whose project
	 * disagrees with its topic's, so letting the two drift in the form would only
	 * produce a 400 on save. Clearing the topic leaves the project alone.
	 */
	const selectTopic = useCallback(
		(value: string) => {
			const topic = topics.find((t) => String(t.id) === value)

			setState((prev) => ({
				...prev,
				topicId: value,
				projectSlug:
					topic == null ? prev.projectSlug : (topic.projectSlug ?? NONE),
			}))
		},
		// `setState` is the stable setter from `useFormState`; listed to satisfy
		// exhaustive-deps now that it comes from a custom hook.
		[topics, setState]
	)

	const isProjectLocked = state.topicId !== NONE

	async function handleSubmit(event: React.SyntheticEvent<HTMLFormElement>) {
		event.preventDefault()

		await save({
			slug: state.slug,
			title: state.title,
			description: state.description,
			body: state.body,
			projectSlug: state.projectSlug === NONE ? null : state.projectSlug,
			topicId: state.topicId === NONE ? null : Number(state.topicId),
			// The field is a required `type="number"`, so an empty or non-numeric
			// value can't reach here. No fallback to 0: that is the top of the topic,
			// and a cleared field would move the guide there without a word.
			sortOrder: Number(state.sortOrder),
			published: state.published,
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
					onChange={(e) => setField("title", e.target.value)}
					className="admin-input"
				/>
			</div>

			{/* Not filled from the title, unlike a post's or a project's: a guide's
			    slug is phrased to match the search query it targets, and it's
			    permanent the moment it's indexed or shared. */}
			<SlugField
				value={state.slug}
				onChange={(slug) => setField("slug", slug)}
				placeholder="how-to-keep-a-decision-journal"
				hint="Permanent once shared or indexed. Phrase it like the search query."
			/>

			<DescriptionField
				value={state.description}
				onChange={(v) => setField("description", v)}
				placeholder="150–160 characters. Meta description, OG description, and preview text."
				isRequired
			/>

			<div className="flex flex-col gap-1.5">
				<label htmlFor="topicId" className="text-secondary text-sm font-medium">
					Topic
				</label>
				<select
					id="topicId"
					value={state.topicId}
					onChange={(e) => selectTopic(e.target.value)}
					className="admin-input"
				>
					<option value={NONE}>No topic (standalone)</option>
					{topics.map((topic) => (
						<option key={topic.id} value={String(topic.id)}>
							{topic.published ? topic.title : `${topic.title} (draft)`}
						</option>
					))}
				</select>
			</div>

			<div className="flex flex-col gap-1.5">
				<label
					htmlFor="projectSlug"
					className="text-secondary text-sm font-medium"
				>
					Project
				</label>
				<select
					id="projectSlug"
					value={state.projectSlug}
					disabled={isProjectLocked}
					onChange={(e) => setField("projectSlug", e.target.value)}
					aria-describedby="projectSlug-help"
					className="admin-input disabled:opacity-50"
				>
					<option value={NONE}>No project</option>
					{projects.map((project) => (
						<option key={project.slug} value={project.slug}>
							{project.name}
						</option>
					))}
				</select>
				<p id="projectSlug-help" className="text-secondary text-xs">
					{isProjectLocked
						? "Set by the topic. Clear the topic to choose a different project."
						: "No project means no product link, and it won't be listed on any project page."}
				</p>
			</div>

			<div className="flex flex-col gap-1.5">
				<label
					htmlFor="sortOrder"
					className="text-secondary text-sm font-medium"
				>
					Sort order
				</label>
				<input
					id="sortOrder"
					type="number"
					required
					min={0}
					step={1}
					value={state.sortOrder}
					onChange={(e) => setField("sortOrder", e.target.value)}
					className="admin-input"
				/>
				<p className="text-secondary text-xs">Position within its topic.</p>
			</div>

			<div className="flex flex-col gap-1.5">
				{/* Section heading, not a control label — the inner `<label>` wraps
				    and toggles the checkbox. */}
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

			<div className="flex flex-col gap-1.5">
				{/* `MarkdownEditor` is a composite (toolbar + textarea + preview), so
				    there's no single element to bind via `htmlFor`. */}
				<span className="text-secondary text-sm font-medium">Body</span>
				<MarkdownEditor
					value={state.body}
					onChange={(v) => setField("body", v)}
					placeholder="Write the guide in markdown. No H1 — the page renders the title."
				/>
			</div>

			{error && <ErrorMessage>{error}</ErrorMessage>}

			<div className="flex items-center justify-between">
				<button
					type="submit"
					disabled={isSubmitting || isDescriptionOverCap(state.description)}
					className="admin-submit-btn"
				>
					{isSubmitting ? "Saving…" : "Save guide"}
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
