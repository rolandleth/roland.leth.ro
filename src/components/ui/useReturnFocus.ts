"use client"

import { useCallback, useRef } from "react"

/**
 * Hands focus back to the button that opened something, for a button that
 * unmounts while the thing is open. It usually comes back only once the exit
 * animation ends, so the focus call waits for the button to mount again.
 *
 * Call `returnFocus` on a close from inside (Escape, a cancel button), not on an
 * outside click, which already put focus where the visitor wants it.
 */
export function useReturnFocus() {
	const trigger = useRef<HTMLButtonElement | null>(null)
	const isWaiting = useRef(false)

	const triggerRef = useCallback((node: HTMLButtonElement) => {
		trigger.current = node

		if (isWaiting.current) {
			isWaiting.current = false
			node.focus()
		}

		return () => {
			if (trigger.current === node) {
				trigger.current = null
			}
		}
	}, [])

	const returnFocus = useCallback(() => {
		// Still there when the close comes before its own exit animation ends.
		if (trigger.current !== null) {
			trigger.current.focus()
			return
		}

		isWaiting.current = true
	}, [])

	return { triggerRef, returnFocus }
}
