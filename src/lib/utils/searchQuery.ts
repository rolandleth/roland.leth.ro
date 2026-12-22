/**
 * Shortest query that searches. A single letter matches almost every post, at
 * the cost of a full scan over the bodies.
 */
export const MIN_SEARCH_QUERY_LENGTH = 2

/** Longest query that searches; anything past it is cut. */
export const MAX_SEARCH_QUERY_LENGTH = 100

/**
 * The query to search for, from a raw `?q=` value. Every shape a URL can carry
 * has to come out as a usable string: a repeated parameter arrives as an array,
 * and Postgres refuses a string with a NUL in it, so both would be a 500.
 */
export function normalizeSearchQuery(
	value: string | string[] | undefined
): string {
	const raw = Array.isArray(value) ? value[0] : value

	if (raw == null) {
		return ""
	}

	const text = raw.replace(/\p{Cc}/gu, " ").trim()

	// By code point, so a cut never leaves half an emoji.
	return Array.from(text).slice(0, MAX_SEARCH_QUERY_LENGTH).join("").trim()
}
