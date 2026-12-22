import { unstable_cache } from "next/cache"
import type { BoundedWrapperCache } from "@/lib/db/boundedCache"

/**
 * A date column on a row that may come from the cache. `unstable_cache` stores
 * JSON, so a hit returns an ISO string where the query returned a `Date`. Wrap
 * it in `new Date()`, which takes both; a method called on it directly crashes
 * on the first cache hit.
 */
export type CachedDate = Date | string

/**
 * Thrown inside an `unstable_cache` callback when the underlying row doesn't
 * exist. `unstable_cache` stores only fulfilled results, so throwing keeps the
 * miss out of the durable cache: a 404 heals on the next request instead of
 * being pinned until a tag bust reaches it (the 2026-07 stale-404 incident —
 * a post's detail page kept serving a cached `null` written before the row
 * existed). Costs one DB hit per request for a nonexistent slug, which
 * `createBoundedWrapperCache` already keeps bounded on the wrapper side.
 *
 * The throw only reaches the lookup when nothing is stored for the key. Over a
 * stale entry `unstable_cache` catches it and returns the old row, so a page
 * that goes away has to be expired: see `detailRevalidationProfile`.
 */
export class CacheMissError extends Error {
	constructor() {
		super("cache miss")
		this.name = "CacheMissError"
	}
}

/**
 * The `revalidateTag` profile for one detail page's own tag.
 *
 * A published page gets `"max"`, which marks it stale. The next visit rebuilds
 * it, and if the database fails right then, the old copy stays up.
 *
 * A page that is gone can't use that. Its rebuild finds no row and throws
 * `CacheMissError`, which looks like the same failure, so the removed page would
 * stay public. `{ expire: 0 }` drops the entry, and the lookup gives a 404.
 *
 * Every single-page bust goes through here with the row's current state, because
 * the last bust of a tag wins: `"max"` moves its expiry a year out, so it would
 * undo an `{ expire: 0 }` that no visit has acted on yet.
 */
export function detailRevalidationProfile(
	isPublished: boolean
): "max" | { expire: number } {
	return isPublished ? "max" : { expire: 0 }
}

/**
 * Runs a cached fetch, converting the deliberate `CacheMissError` signal back
 * into the `null` the lookup API promises. Any other error propagates.
 */
export async function nullOnCacheMiss<T>(
	fetchCached: () => Promise<T>
): Promise<T | null> {
	try {
		return await fetchCached()
	} catch (error) {
		if (error instanceof CacheMissError) {
			return null
		}

		throw error
	}
}

/**
 * Builds (or reuses) a per-key `unstable_cache` wrapper for a nullable detail
 * fetch, and resolves it to the row or `null`. Collapses the identical
 * "cache the row, throw `CacheMissError` on a miss, translate the throw back to
 * `null`" dance every detail lookup (post/project/guide/topic) would otherwise
 * repeat.
 *
 * `fetchRow` runs inside the cache and returns the fully-shaped row (do any
 * transform there) or `null` when the row doesn't exist; the miss is turned into
 * a throw so it's never pinned into the durable cache. Read-time filters that
 * depend on the current clock (scheduled posts/guides) belong at the call site,
 * on the resolved value — not in `fetchRow`, or they'd be frozen into the cache.
 *
 * `shape` is what decides the cached row's fields: the query's `select`, or for
 * an `include` the models' column lists plus the include. It joins the key,
 * because `unstable_cache` keys on the wrapper's source and its key parts, and
 * the wrapper below never changes: without it, an entry written by older code
 * is served to newer code that expects more. Cached project rows from before
 * sections had steps crashed the product page that way. Required, so a new
 * detail lookup can't leave it out. It covers the query, not a transform in
 * `fetchRow`: a transform that changes the row's fields must change `shape` too.
 */
export function wrapNullableDetail<T>(
	wrappers: BoundedWrapperCache<() => Promise<T>>,
	key: string,
	fetchRow: () => Promise<T | null>,
	keyParts: string[],
	tags: string[],
	shape: unknown
): Promise<T | null> {
	const wrapper = wrappers.get(key, () =>
		unstable_cache(
			async () => {
				const row = await fetchRow()

				if (row == null) {
					// Thrown, not returned: `unstable_cache` stores only fulfilled
					// results, so a miss is never pinned into the durable cache. See
					// `CacheMissError`, also for what it does over a stale entry.
					throw new CacheMissError()
				}

				return row
			},
			[...keyParts, JSON.stringify(shape)],
			{ tags }
		)
	)

	return nullOnCacheMiss(wrapper)
}
