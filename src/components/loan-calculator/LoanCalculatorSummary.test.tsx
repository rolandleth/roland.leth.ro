import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import LoanCalculatorSummary from "./LoanCalculatorSummary"
import type { ComputeReturn } from "@/lib/utils/loanCalculator"

const BETTER = "text-teal-700"
const WORSE = "text-orange-700"

/** The difference between two calculators that agree on everything. */
const noDifference: ComputeReturn = {
	baseMonthlyPayment: 0,
	actualMonthlyPayment: 0,
	actualMonthlyPaymentWithExtra: 0,
	total: 0,
	totalInterest: 0,
	percentageOfOverpay: 0,
	durationOfRepay: 0,
	numberOfPaidExtraPayments: 0,
	valueOfPaidExtraPayments: 0,
	repayDurationDifference: 0,
}

function renderComparison(difference: Partial<ComputeReturn>) {
	render(
		<LoanCalculatorSummary
			values={{ ...noDifference, ...difference }}
			isComparison
		/>
	)
}

describe("LoanCalculatorSummary comparison", () => {
	it("shows a second loan that takes longer", () => {
		renderComparison({ durationOfRepay: 12, repayDurationDifference: -12 })

		expect(screen.getByText("12 months")).toHaveClass(WORSE)
		expect(screen.getByText("-12 months")).toHaveClass(WORSE)
	})

	it("shows a second loan that is paid off sooner", () => {
		renderComparison({ durationOfRepay: -12, repayDurationDifference: 12 })

		expect(screen.getByText("-12 months")).toHaveClass(BETTER)
		expect(screen.getByText("12 months")).toHaveClass(BETTER)
	})

	it("shows a longer duration even when neither loan ends early", () => {
		renderComparison({ durationOfRepay: 60 })

		expect(screen.getByText("60 months")).toBeInTheDocument()
	})

	it("leaves the duration out when it's the same", () => {
		renderComparison({ total: 10 })

		expect(screen.queryByText("Loan fulfilled in")).not.toBeInTheDocument()
	})

	it("colours the rate with extra by its own difference", () => {
		// The regular rate went up and the rate with extra went down.
		renderComparison({
			actualMonthlyPayment: 10,
			actualMonthlyPaymentWithExtra: -40,
		})

		expect(screen.getByText("-40.00")).toHaveClass(BETTER)
	})
})
