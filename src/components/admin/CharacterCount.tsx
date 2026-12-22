interface Props {
	/** For the input's `aria-describedby`. */
	id: string
	/** The length that gets stored, which can be shorter than the raw text. */
	length: number
	max: number
}

/**
 * The counter under a length-capped field, used in place of `maxLength`: the
 * browser cuts a long paste at `maxLength` without a word. This shows the whole
 * length and turns red past the cap; the form refuses the save.
 */
export default function CharacterCount({ id, length, max }: Props) {
	const isOverCap = length > max

	return (
		<span
			id={id}
			className={`self-end text-xs ${isOverCap ? "text-red-500" : "text-secondary"}`}
		>
			{length}/{max}
			{isOverCap && " · shorten it to save"}
		</span>
	)
}
