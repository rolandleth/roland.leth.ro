import type { ReactNode, SyntheticEvent } from "react"

interface Props {
	onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
	/**
	 * Disables every control in the form. Set while a save or a delete runs: an
	 * edit made then would miss the request, and the navigation after it would
	 * drop the edit without a word.
	 */
	isLocked: boolean
	children: ReactNode
}

/** The shell of the post, project, guide and topic forms. */
export default function AdminForm({ onSubmit, isLocked, children }: Props) {
	return (
		<form onSubmit={onSubmit}>
			{/* `min-w-0`: a fieldset is otherwise never narrower than its content,
			    so a long line in the editor would widen the page. */}
			<fieldset disabled={isLocked} className="flex min-w-0 flex-col gap-6">
				{children}
			</fieldset>
		</form>
	)
}
