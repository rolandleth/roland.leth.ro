"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef } from "react"
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/utils/searchQuery"

interface Props {
	section: string
	/** Pre-fills the input, e.g. when showing results for a previous query. */
	defaultValue?: string
	placeholder?: string
	/** Rendered to the right of the input, e.g. a close button. */
	action?: React.ReactNode
	className?: string
	autoFocus?: boolean
	onKeyDownEscape?: () => void
}

export default function SearchForm({
	section,
	defaultValue,
	placeholder,
	action,
	className,
	autoFocus,
	onKeyDownEscape,
}: Props) {
	const inputRef = useRef<HTMLInputElement>(null)
	const router = useRouter()

	// Focus moves in an effect, once the input is in the page, instead of through
	// the `autoFocus` attribute: that one runs while React is still mounting and
	// can race AnimatePresence's enter transition.
	useEffect(() => {
		if (autoFocus) {
			inputRef.current?.focus()
		}
	}, [autoFocus])

	// The results page stays mounted from one search to the next, and an input
	// that was typed in ignores a new `defaultValue`. Without this, Back shows
	// the older results under the newer query.
	useEffect(() => {
		if (inputRef.current) {
			inputRef.current.value = defaultValue ?? ""
		}
	}, [defaultValue])

	function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
		e.preventDefault()
		const q = inputRef.current?.value.trim() ?? ""

		if (q.length === 0) {
			return
		}

		router.push(`/blog/${section}/search?q=${encodeURIComponent(q)}`)
	}

	function handleKeyDown(e: React.KeyboardEvent) {
		if (e.key === "Escape") {
			onKeyDownEscape?.()
		}
	}

	return (
		<form
			onSubmit={handleSubmit}
			className={`flex w-full items-center gap-3 ${className ?? ""}`}
		>
			<input
				ref={inputRef}
				type="search"
				name="q"
				aria-label={`Search ${section} posts`}
				maxLength={MAX_SEARCH_QUERY_LENGTH}
				defaultValue={defaultValue}
				placeholder={placeholder}
				onKeyDown={handleKeyDown}
				className="w-full border-b border-(--color-border) bg-transparent pb-1 text-3xl font-bold transition-colors duration-300 outline-none placeholder:font-normal placeholder:opacity-40 focus:border-(--color-accent)"
			/>
			{action}
		</form>
	)
}
