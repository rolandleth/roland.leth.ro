"use client"

import { motion } from "framer-motion"
import { fadeUp } from "@/lib/client/motion"
import { PAGE_SIZE } from "@/lib/utils/pagination"

// A full blog page still staggers card by card. Past it, the cards arrive
// together, so a longer list doesn't keep its last ones hidden for longer.
const MAX_STAGGER_STEPS = PAGE_SIZE - 1

interface Props {
	index: number
	delayMultiplier?: number
	/** For the wrapper, which is the grid item when the card sits in a grid. */
	className?: string
	children: React.ReactNode
}

export default function AnimatedCard({
	index,
	delayMultiplier = 0.06,
	className,
	children,
}: Props) {
	return (
		<motion.div
			className={className}
			{...fadeUp(Math.min(index, MAX_STAGGER_STEPS) * delayMultiplier)}
		>
			{children}
		</motion.div>
	)
}
