"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { isAbortError } from "@/lib/client/isAbortError"

/**
 * A state write deferred until the hook confirms this request is still the
 * latest one. `perform` returns one of these instead of calling setters
 * directly, so a superseded response cannot overwrite newer state — the guard
 * is structural rather than something each call site has to remember.
 */
export type Commit = () => void

/** Shown when the server answered with something that isn't JSON. */
export const UNREADABLE_REPLY_MESSAGE =
	"The server's reply couldn't be read. Please retry."

export interface AdminAction<A extends string> {
	/** Which action is in flight, or `null`. Drives per-button pending labels. */
	pending: A | null
	isBusy: boolean
	error: string | null
	setError: (message: string | null) => void
	run: (
		action: A,
		perform: (signal: AbortSignal) => Promise<Commit | null>,
		reset?: () => void
	) => Promise<void>
}

/**
 * Shared request scaffolding for the admin dashboard panels: pending flag,
 * error state, abort-and-supersede across overlapping clicks, unmount
 * cancellation, and network-error reporting.
 *
 * Extracted because Revalidate and IndexNow had copied the same ~25 lines
 * verbatim, and the copy was inert in both: with every button disabled while
 * `isBusy`, nothing could reach `abort()`. The unmount cleanup here is what
 * makes cancellation real — navigate away mid-request and it's dropped rather
 * than resolving into an unmounted tree.
 *
 * `perform` runs the request and returns a `Commit` thunk holding its state
 * writes; the hook invokes it only if this request is still latest. `run`'s
 * optional `reset` clears the panel's own outcome state up front, so "a new
 * request wipes the last outcome" runs as part of the request lifecycle rather
 * than being re-implemented — and eventually forgotten — at each call site.
 */
export function useAdminAction<A extends string>(options: {
	/** Prefix for console diagnostics, e.g. `[admin:IndexNowPanel]`. */
	logTag: string
	/** Shown when the request never completed (offline, DNS, connection reset). */
	networkErrorMessage: string
}): AdminAction<A> {
	const { logTag, networkErrorMessage } = options

	const [pending, setPending] = useState<A | null>(null)
	const [error, setError] = useState<string | null>(null)
	const abortRef = useRef<AbortController | null>(null)

	// Cancel whatever is in flight when the panel unmounts. Without this the
	// abort path is unreachable, since the buttons disable while a request runs.
	useEffect(() => {
		return () => {
			abortRef.current?.abort()
			abortRef.current = null
		}
	}, [])

	const run = useCallback(
		async (
			action: A,
			perform: (signal: AbortSignal) => Promise<Commit | null>,
			reset?: () => void
		): Promise<void> => {
			reset?.()
			setError(null)
			setPending(action)

			const controller = new AbortController()
			abortRef.current?.abort()
			abortRef.current = controller

			const isLatest = () => abortRef.current === controller

			try {
				const commit = await perform(controller.signal)

				if (isLatest() && commit) {
					commit()
				}
			} catch (err) {
				if (isAbortError(err)) {
					return
				}

				// A superseded request that failed for a real reason must not reach
				// the UI — a newer request owns the state now — but dropping it
				// silently hides intermittent failures under rapid re-submits. Trace
				// it at debug level so it's diagnosable without surfacing to the user.
				if (!isLatest()) {
					// eslint-disable-next-line no-console
					console.debug(`${logTag} superseded request failed`, err)

					return
				}

				// eslint-disable-next-line no-console
				console.warn(`${logTag} request failed`, err)
				// `response.json()` throws a `SyntaxError` on a body that isn't JSON:
				// the server answered, so "network error" would send the admin to
				// check the wrong thing.
				setError(
					err instanceof SyntaxError
						? UNREADABLE_REPLY_MESSAGE
						: networkErrorMessage
				)
			} finally {
				if (isLatest()) {
					setPending(null)
				}
			}
		},
		[logTag, networkErrorMessage]
	)

	return {
		pending,
		isBusy: pending !== null,
		error,
		setError,
		run,
	}
}
