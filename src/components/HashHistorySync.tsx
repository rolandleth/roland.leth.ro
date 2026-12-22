"use client"

import { useEffect } from "react"

/**
 * Keeps Back and Forward working after a plain in-page link
 * (`<a href="#section">`): the skip link, a product page's contents, a hash
 * link in a post. Renders nothing.
 *
 * The browser gives such a link's history entry no state, and Next's router
 * ignores a Back or Forward that lands on an entry without its own state: the
 * URL changed while the page on screen stayed the one being left.
 *
 * The links stay native rather than `next/link`, which scrolls to a section but
 * can't move the point the next Tab starts from, as the browser does.
 */
export default function HashHistorySync() {
	useEffect(() => {
		window.addEventListener("hashchange", adoptHashEntry)

		return () => window.removeEventListener("hashchange", adoptHashEntry)
	}, [])

	return null
}

/**
 * Hands the current history entry to Next when a hash link has just made it.
 * Next patches `replaceState` to update its router from the URL passed in, and
 * the router then writes its own state to the entry.
 *
 * Only for a change of hash alone. On a jump from another page the router still
 * holds the page being left, and would tie this URL to it.
 */
function adoptHashEntry(event: HashChangeEvent) {
	const isSamePage = withoutHash(event.oldURL) === withoutHash(event.newURL)

	if (window.history.state != null || !isSamePage) {
		return
	}

	window.history.replaceState(null, "", window.location.href)
}

function withoutHash(url: string): string {
	return url.split("#", 1)[0]
}
