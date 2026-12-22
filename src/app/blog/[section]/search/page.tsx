import Link from "next/link"
import { notFound } from "next/navigation"
import SearchForm from "@/components/blog/SearchForm"
import EmptyState from "@/components/ui/EmptyState"
import { feedLinkForSection } from "@/lib/content/feed"
import { buildPageMetadata } from "@/lib/content/metadata"
import { SEARCH_RESULT_LIMIT, searchPosts } from "@/lib/db/posts"
import { capitalizeSection, isValidSection } from "@/lib/db/sections"
import { formatDate } from "@/lib/utils/format"
import {
	MIN_SEARCH_QUERY_LENGTH,
	normalizeSearchQuery,
} from "@/lib/utils/searchQuery"
import type { Metadata } from "next"

interface Props {
	params: Promise<{ section: string }>
	/** `q` is an array when the URL repeats it. */
	searchParams: Promise<{ q?: string | string[] }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { section } = await params

	if (!isValidSection(section)) {
		return {}
	}

	const label = capitalizeSection(section)

	const path = `/blog/${section}/search`

	return {
		...buildPageMetadata({
			title: `Search ${label}`,
			description: `Search ${section} posts.`,
			path,
			canonicalPath: path,
			feed: feedLinkForSection(section),
		}),
		// Any `?q=` is a page of its own to a crawler, with nothing on it that
		// the posts don't have.
		robots: { index: false },
	}
}

export default async function SearchPage({ params, searchParams }: Props) {
	const { section } = await params
	const { q } = await searchParams

	if (!isValidSection(section)) {
		notFound()
	}

	const query = normalizeSearchQuery(q)
	const isTooShort = query.length > 0 && query.length < MIN_SEARCH_QUERY_LENGTH
	const results =
		query.length > 0 && !isTooShort ? await searchPosts(section, query) : null

	return (
		<div className="mx-auto w-full max-w-3xl px-4 py-12">
			<h1 className="sr-only">Search {capitalizeSection(section)}</h1>

			<div className="mb-10">
				<SearchForm
					section={section}
					defaultValue={query}
					placeholder="Search…"
				/>
			</div>

			{isTooShort && (
				<p className="text-secondary">
					Type at least {MIN_SEARCH_QUERY_LENGTH} characters to search.
				</p>
			)}

			{results !== null && (
				<div className="mt-8">
					{results.hasMore && (
						<p className="text-secondary mb-4 text-sm">
							Showing the {SEARCH_RESULT_LIMIT} newest matches. Try a more
							specific term to see fewer.
						</p>
					)}

					{results.posts.length === 0 ? (
						<EmptyState
							symbol="?"
							title="Nothing found"
							description={
								<>No posts match &ldquo;{query}&rdquo;. Try a different term.</>
							}
						/>
					) : (
						<ul className="divide-border divide-y">
							{results.posts.map((post) => (
								<li key={post.slug} className="py-4">
									<Link
										href={`/blog/${post.section}/${post.slug}`}
										className="group block"
									>
										<h2 className="font-medium text-pretty transition-colors duration-300 group-hover:text-(--color-accent)">
											{post.title}
										</h2>

										<div className="mt-1 flex gap-3 text-sm text-(--color-secondary)">
											<span>{formatDate(post.datetime)}</span>
											{post.readingTime && (
												<>
													<span aria-hidden>·</span>
													<span>{post.readingTime}</span>
												</>
											)}
										</div>
									</Link>
								</li>
							))}
						</ul>
					)}
				</div>
			)}
		</div>
	)
}
