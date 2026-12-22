"use client"

import { useSyncExternalStore } from "react"

interface Props {
	/**
	 * The year the page was rendered in. `Footer` passes it, so it travels with
	 * the page and hydration sees the same text the HTML holds.
	 */
	renderedYear: number
}

/**
 * The copyright year. Lets `Footer` stay a server component while a page
 * prerendered in one year still shows the next one to its visitors.
 *
 * Hydrates with `renderedYear`, then React re-renders with the visitor's own
 * year if it differs. `suppressHydrationWarning` can't do that: it only hides
 * the mismatch, and React keeps the text from the HTML.
 */
export default function FooterYear({ renderedYear }: Props) {
	return useSyncExternalStore(
		subscribe,
		() => new Date().getFullYear(),
		() => renderedYear
	)
}

// Nothing announces a new year, so there is nothing to listen to: a tab left
// open over New Year catches up on its next render.
function subscribe() {
	return () => {}
}
